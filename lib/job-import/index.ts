import { GoogleGenAI } from "@google/genai";

import { FetchBlockedError, safeFetch, safeFetchJson } from "./safe-fetch";

/*
 * Job link import.
 *
 * Order of attempts (cheapest first):
 *   1. Hiring-platform APIs (Greenhouse, Lever, Ashby): free, structured.
 *   2. schema.org JobPosting data embedded in the page (JSON-LD): free.
 *   3. Gemini on a trimmed plain-text copy of the page, only if enabled
 *      (JOB_IMPORT_AI is not "off") and the user still has AI quota.
 *   4. Page title / Open Graph tags as a last, partial fallback.
 *
 * Results are cached in memory per URL for a day.
 */

export type ImportedJob = {
    position?: string;
    company?: string;
    location?: string;
    salary?: string;
    /** The ad text, when the source provides it (used by "Save to JobTrack" and AI insights). */
    description?: string;
};

const DESCRIPTION_MAX = 20_000;

/** Ad HTML (possibly entity-escaped, as Greenhouse sends it) -> readable text. */
function adText(html: string | undefined | null): string | undefined {
    if (!html) return undefined;
    const text = htmlToText(/&lt;\/?[a-z]/i.test(html) ? decodeEntities(html) : html);
    return text.length >= 80 ? text.slice(0, DESCRIPTION_MAX) : undefined;
}

export type ImportSource =
    | "greenhouse"
    | "lever"
    | "ashby"
    | "personio"
    | "smartrecruiters"
    | "structured-data"
    | "ai"
    | "page-title";

export type ImportResult = {
    source: ImportSource;
    fields: ImportedJob;
    url: string;
};

export class ImportError extends Error {
    constructor(
        message: string,
        readonly status = 422,
    ) {
        super(message);
    }
}

/* -------------------------------------------------------------------------- */
/* Small helpers                                                              */
/* -------------------------------------------------------------------------- */

const ENTITIES: Record<string, string> = {
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
    nbsp: " ",
    ndash: "–",
    mdash: "—",
    euro: "€",
    pound: "£",
};

export function decodeEntities(value: string) {
    return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
        if (code[0] === "#") {
            const n = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
            return Number.isFinite(n) ? String.fromCodePoint(n) : match;
        }
        return ENTITIES[code.toLowerCase()] ?? match;
    });
}

function clean(value: unknown, max = 200): string | undefined {
    if (typeof value !== "string") return undefined;
    const text = decodeEntities(value).replace(/\s+/g, " ").trim();
    return text ? text.slice(0, max) : undefined;
}

function titleCase(slug: string) {
    return slug
        .replace(/[-_]+/g, " ")
        .replace(/\b\w/g, (c) => c.toUpperCase())
        .trim();
}

const CURRENCY: Record<string, string> = { EUR: "€", USD: "$", GBP: "£", CHF: "CHF ", CAD: "CA$", AUD: "A$" };

function money(n: number) {
    if (!Number.isFinite(n)) return "";
    if (n >= 1000) {
        const k = n / 1000;
        return `${Number.isInteger(k) ? k : k.toFixed(1)}k`;
    }
    return String(Math.round(n));
}

const UNIT: Record<string, string> = {
    HOUR: "/hr",
    HOURLY: "/hr",
    DAY: "/day",
    DAILY: "/day",
    WEEK: "/wk",
    WEEKLY: "/wk",
    MONTH: "/mo",
    MONTHLY: "/mo",
    "PER-HOUR-WAGE": "/hr",
    "PER-MONTH-SALARY": "/mo",
};

export function formatSalary(min?: number, max?: number, currency?: string, unit?: string) {
    const lo = Number(min);
    const hi = Number(max);
    const hasLo = Number.isFinite(lo) && lo > 0;
    const hasHi = Number.isFinite(hi) && hi > 0;
    if (!hasLo && !hasHi) return undefined;

    const symbol = currency ? CURRENCY[currency.toUpperCase()] ?? `${currency.toUpperCase()} ` : "";
    const range = hasLo && hasHi && lo !== hi ? `${money(lo)}–${money(hi)}` : money(hasLo ? lo : hi);
    const suffix = unit ? UNIT[unit.toUpperCase()] ?? "" : "";

    return `${symbol}${range}${suffix}`;
}

function joinLocation(parts: Array<string | undefined>) {
    const seen = new Set<string>();
    return parts
        .map((part) => part?.trim())
        .filter((part): part is string => {
            if (!part || seen.has(part.toLowerCase())) return false;
            seen.add(part.toLowerCase());
            return true;
        })
        .join(", ");
}

function withRemote(location: string | undefined, remote: boolean) {
    if (!remote) return location;
    if (!location) return "Remote";
    return /remote/i.test(location) ? location : `${location} (remote)`;
}

export function normalizeUrl(input: string) {
    const url = new URL(input.trim());
    url.hash = "";
    for (const key of [...url.searchParams.keys()]) {
        if (/^(utm_|ref$|refid|trk|source$|src$|gclid|fbclid)/i.test(key)) url.searchParams.delete(key);
    }
    return url.toString();
}

/* -------------------------------------------------------------------------- */
/* 1. Hiring platform APIs                                                    */
/* -------------------------------------------------------------------------- */

type GreenhouseJob = {
    title?: string;
    company_name?: string;
    location?: { name?: string };
    pay_input_ranges?: Array<{ min_cents?: number; max_cents?: number; currency_type?: string }>;
    content?: string;
};

async function fromGreenhouse(url: URL): Promise<ImportedJob | null> {
    if (!/(^|\.)greenhouse\.io$/.test(url.hostname)) return null;

    let board: string | undefined;
    let jobId: string | undefined;

    const path = url.pathname.match(/^\/([^/]+)\/jobs\/(\d+)/);
    if (path) [, board, jobId] = path;

    if (!path && url.pathname.startsWith("/embed/job_app")) {
        board = url.searchParams.get("for") ?? undefined;
        jobId = url.searchParams.get("token") ?? undefined;
    }

    if (!board || !jobId) return null;

    const apiHost = url.hostname.includes(".eu.") ? "boards-api.eu.greenhouse.io" : "boards-api.greenhouse.io";
    const job = await safeFetchJson<GreenhouseJob>(
        `https://${apiHost}/v1/boards/${encodeURIComponent(board)}/jobs/${jobId}?pay_transparency=true`,
    );
    if (!job?.title) return null;

    let company = clean(job.company_name);
    if (!company) {
        const info = await safeFetchJson<{ name?: string }>(
            `https://${apiHost}/v1/boards/${encodeURIComponent(board)}`,
        );
        company = clean(info?.name) ?? titleCase(board);
    }

    const pay = job.pay_input_ranges?.[0];

    return {
        position: clean(job.title),
        company,
        location: clean(job.location?.name),
        description: adText(job.content),
        salary: pay
            ? formatSalary(
                pay.min_cents ? pay.min_cents / 100 : undefined,
                pay.max_cents ? pay.max_cents / 100 : undefined,
                pay.currency_type,
            )
            : undefined,
    };
}

type LeverPosting = {
    text?: string;
    workplaceType?: string;
    categories?: { location?: string; allLocations?: string[] };
    salaryRange?: { min?: number; max?: number; currency?: string; interval?: string };
    description?: string;
    lists?: Array<{ text?: string; content?: string }>;
    additional?: string;
};

async function fromLever(url: URL): Promise<ImportedJob | null> {
    const host = url.hostname;
    if (host !== "jobs.lever.co" && host !== "jobs.eu.lever.co") return null;

    const match = url.pathname.match(/^\/([^/]+)\/([0-9a-f-]{36})/i);
    if (!match) return null;

    const [, company, id] = match;
    const apiHost = host === "jobs.eu.lever.co" ? "api.eu.lever.co" : "api.lever.co";
    const posting = await safeFetchJson<LeverPosting>(
        `https://${apiHost}/v0/postings/${encodeURIComponent(company)}/${id}`,
    );
    if (!posting?.text) return null;

    const interval = posting.salaryRange?.interval ?? "";
    const unit = /hour/i.test(interval) ? "HOUR" : /month/i.test(interval) ? "MONTH" : undefined;

    return {
        position: clean(posting.text),
        company: titleCase(company),
        location: withRemote(clean(posting.categories?.location), posting.workplaceType === "remote"),
        description: adText(
            [posting.description, ...(posting.lists ?? []).map((l) => `<h3>${l.text ?? ""}</h3><ul>${l.content ?? ""}</ul>`), posting.additional]
                .filter(Boolean)
                .join("\n"),
        ),
        salary: posting.salaryRange
            ? formatSalary(posting.salaryRange.min, posting.salaryRange.max, posting.salaryRange.currency, unit)
            : undefined,
    };
}

type AshbyBoard = {
    jobs?: Array<{
        id?: string;
        title?: string;
        location?: string;
        isRemote?: boolean;
        compensation?: { compensationTierSummary?: string; scrapeableCompensationSalarySummary?: string };
        descriptionHtml?: string;
    }>;
};

async function fromAshby(url: URL): Promise<ImportedJob | null> {
    if (url.hostname !== "jobs.ashbyhq.com") return null;

    const match = url.pathname.match(/^\/([^/]+)\/([0-9a-f-]{36})/i);
    if (!match) return null;

    const [, org, id] = match;
    const board = await safeFetchJson<AshbyBoard>(
        `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(org)}?includeCompensation=true`,
    );
    const job = board?.jobs?.find((item) => item.id === id);
    if (!job?.title) return null;

    return {
        position: clean(job.title),
        company: titleCase(decodeURIComponent(org)),
        location: withRemote(clean(job.location), Boolean(job.isRemote)),
        description: adText(job.descriptionHtml),
        salary: clean(
            job.compensation?.scrapeableCompensationSalarySummary ?? job.compensation?.compensationTierSummary,
            100,
        ),
    };
}

/* Personio (very common with German employers): public XML feed per company. */

function xmlTag(block: string, tag: string) {
    const m = block.match(new RegExp(`<${tag}>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</${tag}>`, "i"));
    return clean(m?.[1]);
}

async function fromPersonio(url: URL): Promise<ImportedJob | null> {
    const host = url.hostname.match(/^([a-z0-9-]+)\.jobs\.personio\.(de|com)$/i);
    const id = url.pathname.match(/^\/job\/(\d+)/)?.[1];
    if (!host || !id) return null;

    const [, subdomain, tld] = host;
    const lang = url.searchParams.get("language") ?? "de";
    const feed = await safeFetch(`https://${subdomain}.jobs.personio.${tld}/xml?language=${encodeURIComponent(lang)}`, {
        accept: "application/xml,text/xml",
    });
    if (feed.status !== 200) return null;

    const position = [...feed.body.matchAll(/<position>([\s\S]*?)<\/position>/gi)]
        .map((m) => m[1])
        .find((block) => xmlTag(block, "id") === id);
    if (!position) return null;

    const offices = [xmlTag(position, "office"), ...[...position.matchAll(/<additionalOffice>([\s\S]*?)<\/additionalOffice>/gi)].map((m) => clean(m[1]))].filter(Boolean) as string[];

    return {
        position: xmlTag(position, "name"),
        company: xmlTag(position, "subcompany") ?? titleCase(subdomain),
        location: offices.length > 1 ? `${offices[0]} +${offices.length - 1}` : offices[0],
        description: adText(
            [...position.matchAll(/<jobDescription>([\s\S]*?)<\/jobDescription>/gi)]
                .map((m) => {
                    const block = m[1];
                    const name = block.match(/<name>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/name>/i)?.[1] ?? "";
                    const value = block.match(/<value>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/value>/i)?.[1] ?? "";
                    return `<h3>${name}</h3>${value}`;
                })
                .join("\n"),
        ),
    };
}

/* SmartRecruiters: public postings API. */

type SmartRecruitersPosting = {
    name?: string;
    company?: { name?: string };
    location?: { city?: string; region?: string; country?: string; remote?: boolean; fullLocation?: string };
    jobAd?: { sections?: Record<string, { title?: string; text?: string }> };
};

async function fromSmartRecruiters(url: URL): Promise<ImportedJob | null> {
    if (url.hostname !== "jobs.smartrecruiters.com" && url.hostname !== "careers.smartrecruiters.com") return null;

    const match = url.pathname.match(/^\/([^/]+)\/(\d+)/);
    if (!match) return null;

    const [, company, id] = match;
    const posting = await safeFetchJson<SmartRecruitersPosting>(
        `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(company)}/postings/${id}`,
    );
    if (!posting?.name) return null;

    const loc = posting.location;
    const location = loc?.fullLocation ? clean(loc.fullLocation) : joinLocation([loc?.city, loc?.country?.toUpperCase()]) || undefined;

    return {
        position: clean(posting.name),
        company: clean(posting.company?.name) ?? titleCase(company),
        location: withRemote(location, Boolean(loc?.remote)),
        description: adText(
            Object.values(posting.jobAd?.sections ?? {})
                .map((section) => `<h3>${section.title ?? ""}</h3>${section.text ?? ""}`)
                .join("\n"),
        ),
    };
}

/* -------------------------------------------------------------------------- */
/* 2. schema.org JobPosting (JSON-LD)                                         */
/* -------------------------------------------------------------------------- */

type Json = Record<string, unknown>;

function asArray<T>(value: T | T[] | undefined | null): T[] {
    if (value == null) return [];
    return Array.isArray(value) ? value : [value];
}

function findJobPostings(node: unknown, out: Json[] = []): Json[] {
    if (Array.isArray(node)) {
        node.forEach((item) => findJobPostings(item, out));
    } else if (node && typeof node === "object") {
        const obj = node as Json;
        const types = asArray(obj["@type"] as string | string[]);
        if (types.some((type) => String(type).toLowerCase() === "jobposting")) out.push(obj);
        if (obj["@graph"]) findJobPostings(obj["@graph"], out);
    }
    return out;
}

function nameOf(value: unknown): string | undefined {
    if (typeof value === "string") return clean(value);
    if (value && typeof value === "object") return clean((value as Json).name);
    return undefined;
}

function placeToString(place: unknown): string | undefined {
    if (!place || typeof place !== "object") return clean(place);
    const address = (place as Json).address ?? place;
    if (typeof address === "string") return clean(address);
    if (!address || typeof address !== "object") return undefined;

    const a = address as Json;
    return joinLocation([
        clean(a.addressLocality),
        clean(a.addressRegion),
        nameOf(a.addressCountry),
    ]) || undefined;
}

export function fromJsonLd(html: string): ImportedJob | null {
    const blocks = html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
    const postings: Json[] = [];

    for (const [, raw] of blocks) {
        try {
            findJobPostings(JSON.parse(raw.trim()), postings);
        } catch {
            // Some sites ship invalid JSON-LD; ignore that block.
        }
    }

    const job = postings[0];
    if (!job) return null;

    const places = asArray(job.jobLocation).map(placeToString).filter(Boolean) as string[];
    let location: string | undefined = places[0];
    if (places.length > 1) location = `${places[0]} +${places.length - 1}`;

    const remote = String(job.jobLocationType ?? "").toUpperCase() === "TELECOMMUTE";
    if (!location && remote) {
        const where = asArray(job.applicantLocationRequirements).map(nameOf).filter(Boolean)[0];
        location = where ? `Remote, ${where}` : "Remote";
    }

    let salary: string | undefined;
    const base = job.baseSalary as Json | undefined;
    if (base && typeof base === "object") {
        const value = base.value as Json | number | undefined;
        if (typeof value === "number") {
            salary = formatSalary(value, undefined, clean(base.currency));
        } else if (value && typeof value === "object") {
            salary = formatSalary(
                Number(value.minValue ?? value.value),
                Number(value.maxValue),
                clean(base.currency) ?? clean(value.currency),
                clean(value.unitText),
            );
        }
    }

    const result: ImportedJob = {
        position: clean(job.title),
        company: nameOf(job.hiringOrganization),
        location: withRemote(location, remote && Boolean(location) && !/remote/i.test(location ?? "")),
        salary,
        description: adText(typeof job.description === "string" ? job.description : undefined),
    };

    return result.position ? result : null;
}

/* -------------------------------------------------------------------------- */
/* 3. Gemini fallback on trimmed page text                                    */
/* -------------------------------------------------------------------------- */

const AI_INPUT_CHARS = 6_000;

export function aiImportEnabled() {
    const flag = (process.env.JOB_IMPORT_AI ?? "on").toLowerCase();
    return Boolean(process.env.GEMINI_API_KEY) && !["off", "false", "0", "no"].includes(flag);
}

export function htmlToText(html: string) {
    return decodeEntities(
        html
            .replace(/<(script|style|noscript|svg|template|iframe)[\s\S]*?<\/\1>/gi, " ")
            .replace(/<(nav|footer|header)[\s\S]*?<\/\1>/gi, " ")
            .replace(/<(br|\/p|\/div|\/li|\/h\d|\/tr)[^>]*>/gi, "\n")
            .replace(/<[^>]+>/g, " "),
    )
        .replace(/[ \t\f\v]+/g, " ")
        .replace(/\s*\n\s*/g, "\n")
        .replace(/\n{2,}/g, "\n")
        .trim();
}

let genai: GoogleGenAI | null = null;

async function fromAi(pageText: string, pageTitle: string | undefined): Promise<ImportedJob | null> {
    genai ??= new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

    const text = pageText.slice(0, AI_INPUT_CHARS);
    if (text.length < 80) return null;

    const response = await genai.models.generateContent({
        model: process.env.JOB_IMPORT_AI_MODEL || "gemini-3.6-flash",
        contents:
            "Extract the job posting details from this web page text. " +
            "Use only what the text states; leave a field empty if it is not there. " +
            "salary: short form like '€55k–65k' or '$40/hr'. location: city and country, or 'Remote'.\n\n" +
            (pageTitle ? `Page title: ${pageTitle}\n\n` : "") +
            text,
        config: {
            temperature: 0,
            responseMimeType: "application/json",
            responseJsonSchema: {
                type: "object",
                properties: {
                    isJobPosting: { type: "boolean" },
                    position: { type: "string" },
                    company: { type: "string" },
                    location: { type: "string" },
                    salary: { type: "string" },
                },
                required: ["isJobPosting"],
            },
        },
    });

    let data: Record<string, unknown>;
    try {
        data = JSON.parse(response.text ?? "{}");
    } catch {
        return null;
    }

    if (!data.isJobPosting) return null;

    const result: ImportedJob = {
        position: clean(data.position),
        company: clean(data.company),
        location: clean(data.location),
        salary: clean(data.salary, 100),
    };

    return result.position ? result : null;
}

/* -------------------------------------------------------------------------- */
/* 4. Page title / Open Graph                                                 */
/* -------------------------------------------------------------------------- */

function metaContent(html: string, key: string) {
    const re = new RegExp(
        `<meta[^>]+(?:property|name)=["']${key}["'][^>]*content=["']([^"']*)["']|<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${key}["']`,
        "i",
    );
    const m = html.match(re);
    return clean(m?.[1] ?? m?.[2]);
}

export function fromMeta(html: string): ImportedJob | null {
    const title = metaContent(html, "og:title") ?? clean(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]);
    if (!title) return null;

    const site = metaContent(html, "og:site_name");
    // "Senior Engineer - Acme | Careers" -> "Senior Engineer"
    const position = title.split(/\s+[|–—-]\s+/)[0]?.trim();

    return position ? { position, company: site } : null;
}

/* -------------------------------------------------------------------------- */
/* Orchestration                                                              */
/* -------------------------------------------------------------------------- */

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const cache = new Map<string, { at: number; result: ImportResult }>();

function remember(key: string, result: ImportResult) {
    if (cache.size > 500) cache.delete(cache.keys().next().value!);
    cache.set(key, { at: Date.now(), result });
    return result;
}

export async function importJobFromUrl(
    rawUrl: string,
    { allowAi }: { allowAi: () => Promise<boolean> },
): Promise<ImportResult> {
    let key: string;
    try {
        key = normalizeUrl(rawUrl);
    } catch {
        throw new ImportError("That doesn't look like a link. Paste the full address, starting with https://", 400);
    }

    const cached = cache.get(key);
    if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.result;

    const url = new URL(key);

    if (/(^|\.)linkedin\.com$/.test(url.hostname)) {
        throw new ImportError(
            "LinkedIn doesn't allow its job pages to be read automatically. Open the job on the company's careers page and paste that link, or fill the form in by hand.",
        );
    }

    try {
        for (const [source, extractor] of [
            ["greenhouse", fromGreenhouse],
            ["lever", fromLever],
            ["ashby", fromAshby],
            ["personio", fromPersonio],
            ["smartrecruiters", fromSmartRecruiters],
        ] as const) {
            const fields = await extractor(url).catch(() => null);
            if (fields?.position) return remember(key, { source, fields, url: key });
        }

        const page = await safeFetch(key);

        if (page.status === 401 || page.status === 403 || page.status === 429) {
            throw new ImportError("That website blocked the request. Fill the form in by hand, or try the company's own careers page.");
        }
        if (page.status === 404 || page.status === 410) {
            throw new ImportError("That job page no longer exists. The posting may have closed.");
        }
        if (page.status >= 400) {
            throw new ImportError(`That website returned an error (${page.status}). Try again later or fill the form in by hand.`);
        }

        const structured = fromJsonLd(page.body);
        if (structured) return remember(key, { source: "structured-data", fields: structured, url: key });

        const meta = fromMeta(page.body);

        if (aiImportEnabled() && (await allowAi())) {
            const ai = await fromAi(htmlToText(page.body), meta?.position).catch((error) => {
                console.error("[job-import] AI fallback failed:", error);
                return null;
            });
            if (ai) return remember(key, { source: "ai", fields: ai, url: key });
        }

        if (meta) return { source: "page-title", fields: meta, url: key };

        throw new ImportError("No job details were found on that page. Fill the form in by hand.");
    } catch (error) {
        if (error instanceof ImportError) throw error;
        if (error instanceof FetchBlockedError) throw new ImportError(error.message, 400);
        if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
            throw new ImportError("That website took too long to respond. Try again, or fill the form in by hand.");
        }
        console.error("[job-import] Unexpected error:", error);
        throw new ImportError("That page couldn't be read. Fill the form in by hand.");
    }
}
