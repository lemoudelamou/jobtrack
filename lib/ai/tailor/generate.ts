import { randomUUID } from "node:crypto";
import { GoogleGenAI, ThinkingLevel } from "@google/genai";

import type { CvEntry, CvStructure, TailoredCv } from "./types";

/*
 * "Tailor my CV for this job": one Gemini call returns the CV's structure,
 * a suggested summary, rewritten bullet points and gaps.
 *
 * Nothing may be invented. The prompt says so, and the answer is checked:
 *   - every edit must point at text that really is in the CV, otherwise
 *     it's dropped;
 *   - a suggestion may not bring in numbers (years, %, team sizes…) that
 *     the original line doesn't have;
 *   - bullets in the CV structure must come from the CV text.
 */

const MODEL = process.env.GEMINI_MODEL || "gemini-3.6-flash";
/** Used when the main model is overloaded (Google's moving "latest Flash" alias). */
const FALLBACK_MODEL = process.env.GEMINI_FALLBACK_MODEL || "gemini-flash-latest";
const CV_CHARS = 15_000;
const AD_CHARS = 8_000;
const MAX_EDITS = 12;
const REQUEST_TIMEOUT_MS = 50_000;

export class TailorError extends Error {
    constructor(
        message: string,
        readonly status = 422,
    ) {
        super(message);
    }
}

let genai: GoogleGenAI | null = null;

/* ----------------------------- checking ----------------------------- */

function norm(text: string) {
    return text
        .toLowerCase()
        .replace(/[‐-―−]/g, "-")
        .replace(/[“”„"]/g, '"')
        .replace(/[‘’']/g, "'")
        .replace(/^[\s•·▪●◦\-–*]+/gm, "")
        .replace(/\s+/g, " ")
        .trim();
}

function words(text: string) {
    return norm(text)
        .split(/[^a-z0-9äöüß+#.]+/i)
        .filter((w) => w.length >= 3);
}

/** True if this text appears in the CV (exactly, or with ≥ 90% of its words in order-insensitive form). */
function inCv(fragment: string, cvNorm: string, cvWords: Set<string>) {
    const f = norm(fragment);
    if (f.length < 8) return false;
    if (cvNorm.includes(f)) return true;
    const w = words(fragment);
    if (w.length < 3) return false;
    return w.filter((x) => cvWords.has(x)).length / w.length >= 0.9;
}

const NUMBER = /\d+(?:[.,]\d+)?\s*%?/g;

/**
 * Names that a summary may not make up: degrees ("B.Eng."), acronyms ("ROS"),
 * versioned or hyphenated tech names ("Zynq-7000", "C++"). Each must appear in
 * the CV, or in the job ad (e.g. the company name).
 */
function unknownTerms(text: string, known: string) {
    const terms =
        text.match(
            /\b(?:[A-Za-z]{1,4}\.){1,3}[A-Za-z]{0,4}\.?|\b[A-Z][A-Z0-9+#]{1,}\b|\b\w+(?:-\w+)*\d\w*|\b[A-Za-z]+\+\+|\b[A-Za-z]+#|(?<![\w.])[A-Z](?![\w.])/g,
        ) ?? [];
    return terms.filter((t) => !hasTerm(known, norm(t)));
}

/** Whole-word lookup, so "C" isn't found inside every word with a c in it. */
function hasTerm(known: string, term: string) {
    if (term.length > 4) return known.includes(term);
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?:^|[^a-z0-9äöüß])${escaped}(?![a-z0-9äöüß])`).test(known);
}

/** A suggestion may only use numbers that the original line (or the CV) already has. */
function addsNumbers(original: string, suggested: string, cvNorm: string) {
    const known = new Set((original.match(NUMBER) ?? []).map((n) => n.replace(/\s/g, "")));
    return (suggested.match(NUMBER) ?? []).some((n) => {
        const value = n.replace(/\s/g, "");
        return !known.has(value) && !cvNorm.includes(value);
    });
}

function cleanEntries(entries: unknown, cvNorm: string, cvWords: Set<string>): CvEntry[] {
    if (!Array.isArray(entries)) return [];
    return entries
        .filter((e): e is Record<string, unknown> => Boolean(e) && typeof e === "object")
        .map((e) => ({
            title: String(e.title ?? "").trim(),
            organisation: typeof e.organisation === "string" ? e.organisation.trim() || undefined : undefined,
            period: typeof e.period === "string" ? e.period.trim() || undefined : undefined,
            location: typeof e.location === "string" ? e.location.trim() || undefined : undefined,
            bullets: (Array.isArray(e.bullets) ? e.bullets : [])
                .map((b) => String(b).trim())
                .filter((b) => b && inCv(b, cvNorm, cvWords)),
        }))
        .filter((e) => e.title);
}

const strings = (value: unknown, max = 40) =>
    (Array.isArray(value) ? value : []).map((v) => String(v).trim()).filter(Boolean).slice(0, max);

/* ------------------------------ prompt ------------------------------ */

const entrySchema = {
    type: "object",
    properties: {
        title: { type: "string" },
        organisation: { type: "string" },
        period: { type: "string" },
        location: { type: "string" },
        bullets: { type: "array", items: { type: "string" } },
    },
    required: ["title", "bullets"],
};

const schema = {
    type: "object",
    properties: {
        cv: {
            type: "object",
            properties: {
                name: { type: "string" },
                headline: { type: "string" },
                contact: { type: "array", items: { type: "string" } },
                summary: { type: "string" },
                experience: { type: "array", items: entrySchema },
                education: { type: "array", items: entrySchema },
                projects: { type: "array", items: entrySchema },
                skills: { type: "array", items: { type: "string" } },
                languages: { type: "array", items: { type: "string" } },
                other: {
                    type: "array",
                    items: {
                        type: "object",
                        properties: { heading: { type: "string" }, items: { type: "array", items: { type: "string" } } },
                        required: ["heading", "items"],
                    },
                },
            },
            required: ["contact", "experience", "education", "projects", "skills", "languages", "other"],
        },
        summary: {
            type: "object",
            properties: { original: { type: "string" }, suggested: { type: "string" }, why: { type: "string" } },
            required: ["suggested", "why"],
        },
        edits: {
            type: "array",
            items: {
                type: "object",
                properties: {
                    original: { type: "string" },
                    suggested: { type: "string" },
                    why: { type: "string" },
                    keywords: { type: "array", items: { type: "string" } },
                },
                required: ["original", "suggested", "why", "keywords"],
            },
        },
        skillsToLead: { type: "array", items: { type: "string" } },
        gaps: {
            type: "array",
            items: {
                type: "object",
                properties: { requirement: { type: "string" }, advice: { type: "string" } },
                required: ["requirement", "advice"],
            },
        },
    },
    required: ["cv", "summary", "edits", "skillsToLead", "gaps"],
};

function prompt(cvText: string, job: JobInput) {
    return `You help a job seeker tailor their CV to one specific job.

STRICT RULES
- Never invent anything: no new employers, titles, dates, degrees, tools, skills, certifications, numbers, team sizes or results. Only rephrase, reorder and emphasise what the CV already says.
- Use the job ad's wording for things the CV really shows (e.g. the CV says "built backend interfaces" and the ad says "REST APIs" -> only if the CV makes clear they were REST APIs).
- Write every suggestion in the same language as the CV.
- Do not add activities, qualities or standards the original line doesn't state: "tested" stays tested (not "commissioned"), no "fail-safe", "robust", "according to standards", "production-grade" unless the CV says so.
- If the job needs something the CV does not show, put it in "gaps", never in the edits.

WHAT TO RETURN
1. cv: the CV's content as structure. Bullets must be copied word for word from the CV text. Put anything that fits no section into "other".
2. summary: a 2-3 sentence profile/summary for the top of the CV aimed at this job, built only from facts in the CV; name the highest degree. "original" = the CV's current summary if it has one (word for word), else empty.
3. edits: up to ${MAX_EDITS} bullet points from the CV worth rewriting for this job, most important first. "original" must be one bullet copied exactly from the CV. "suggested" keeps the facts and only changes wording/emphasis. "why" says in one sentence what it brings out for this job. "keywords" = job-ad terms the suggestion now uses.
4. skillsToLead: up to 8 skills from the CV to list first for this job (only skills the CV shows).
5. gaps: up to 5 important requirements of the job the CV does not show, each with short honest advice (e.g. "Mention it if you have used it, even in a project").

JOB
Title: ${job.position}
Company: ${job.company}
Location: ${job.location}
${job.description ? `Job ad:\n${job.description.slice(0, AD_CHARS)}` : `No ad text saved.${job.jobUrl ? ` Ad link (not readable here): ${job.jobUrl}` : ""} Work from the title and company.`}

CV (plain text extracted from the applicant's PDF)
${cvText.slice(0, CV_CHARS)}`;
}

/* ------------------------------ generate ------------------------------ */

export type JobInput = {
    position: string;
    company: string;
    location: string;
    jobUrl: string | null;
    description?: string;
};

export async function tailorCv(cvText: string, job: JobInput): Promise<TailoredCv> {
    if (!process.env.GEMINI_API_KEY) throw new TailorError("AI isn't set up for this app (GEMINI_API_KEY).", 503);
    genai ??= new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

    let raw = "";
    // Google sometimes answers 503 "high demand" (or hangs): one retry, on the fallback model.
    const waits = [0, 2000];
    for (let attempt = 0; ; attempt++) {
        try {
            if (waits[attempt]) await new Promise((resolve) => setTimeout(resolve, waits[attempt]));
            const response = await genai.models.generateContent({
                // Last try goes to the fallback model, which is often less busy.
                model: attempt === waits.length - 1 ? FALLBACK_MODEL : MODEL,
                contents: prompt(cvText, job),
                config: {
                    temperature: 0.3,
                    responseMimeType: "application/json",
                    responseJsonSchema: schema,
                    // Rephrasing needs little reasoning; high thinking made this take minutes.
                    thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                    httpOptions: { timeout: REQUEST_TIMEOUT_MS },
                },
            });
            raw = response.text ?? "";
            break;
        } catch (error) {
            const text = error instanceof Error ? error.message : String(error);
            const overloaded = /\b503\b|UNAVAILABLE|overloaded|high demand|timed? ?out|abort/i.test(text);
            if (overloaded && attempt < waits.length - 1) continue;
            if (overloaded) {
                throw new TailorError("Google's AI is overloaded right now. Try again in a minute or two.", 503);
            }
            if (/429|RESOURCE_EXHAUSTED|quota/i.test(text)) {
                throw new TailorError("The AI is busy right now (free-tier limit). Try again in a minute.", 429);
            }
            console.error("[tailor] Gemini failed:", error);
            const detail = process.env.NODE_ENV === "production" ? "" : ` (${text.slice(0, 300)})`;
            throw new TailorError(`The AI didn't answer. Try again in a moment.${detail}`, 502);
        }
    }

    let data: Record<string, unknown>;
    try {
        data = JSON.parse(raw);
    } catch {
        throw new TailorError("The AI's answer couldn't be read. Try again.", 502);
    }

    const cvNorm = norm(cvText);
    const cvWords = new Set(words(cvText));
    const cvRaw = (data.cv ?? {}) as Record<string, unknown>;

    const cv: CvStructure = {
        name: typeof cvRaw.name === "string" ? cvRaw.name.trim() || undefined : undefined,
        headline: typeof cvRaw.headline === "string" ? cvRaw.headline.trim() || undefined : undefined,
        contact: strings(cvRaw.contact, 8),
        summary: typeof cvRaw.summary === "string" ? cvRaw.summary.trim() || undefined : undefined,
        experience: cleanEntries(cvRaw.experience, cvNorm, cvWords),
        education: cleanEntries(cvRaw.education, cvNorm, cvWords),
        projects: cleanEntries(cvRaw.projects, cvNorm, cvWords),
        skills: strings(cvRaw.skills, 60),
        languages: strings(cvRaw.languages, 12),
        other: (Array.isArray(cvRaw.other) ? cvRaw.other : [])
            .map((o: { heading?: unknown; items?: unknown }) => ({ heading: String(o?.heading ?? "").trim(), items: strings(o?.items, 20) }))
            .filter((o) => o.heading && o.items.length),
    };

    // Names a suggestion may use: the CV's, plus the job title and company. Not the
    // ad's: a tool that's only in the ad is exactly what mustn't be claimed.
    const known = `${cvNorm} ${norm(`${job.position} ${job.company}`)}`;

    const rawEdits = Array.isArray(data.edits) ? (data.edits as Array<Record<string, unknown>>) : [];
    const edits = rawEdits
        .map((e) => ({
            id: randomUUID(),
            original: String(e.original ?? "").trim(),
            suggested: String(e.suggested ?? "").trim(),
            why: String(e.why ?? "").trim(),
            keywords: strings(e.keywords, 8),
        }))
        .filter(
            (e) =>
                e.original &&
                e.suggested &&
                norm(e.original) !== norm(e.suggested) &&
                inCv(e.original, cvNorm, cvWords) &&
                !addsNumbers(e.original, e.suggested, cvNorm) &&
                unknownTerms(e.suggested, known).length === 0,
        )
        .slice(0, MAX_EDITS);

    const summaryRaw = (data.summary ?? {}) as Record<string, unknown>;
    const summaryOriginal = String(summaryRaw.original ?? "").trim();
    const summarySuggested = String(summaryRaw.suggested ?? "").trim();

    return {
        cv,
        summary: {
            original: summaryOriginal && inCv(summaryOriginal, cvNorm, cvWords) ? summaryOriginal : cv.summary,
            // A summary that slips in numbers the CV doesn't have is not offered.
            suggested:
                addsNumbers(summaryOriginal, summarySuggested, cvNorm) ||
                unknownTerms(summarySuggested, known).length
                    ? ""
                    : summarySuggested,
            why: String(summaryRaw.why ?? "").trim(),
        },
        edits,
        skillsToLead: strings(data.skillsToLead, 8).filter((s) => cvNorm.includes(norm(s))),
        gaps: (Array.isArray(data.gaps) ? (data.gaps as Array<Record<string, unknown>>) : [])
            .map((g) => ({ requirement: String(g.requirement ?? "").trim(), advice: String(g.advice ?? "").trim() }))
            .filter((g) => g.requirement)
            .slice(0, 5),
        droppedEdits: rawEdits.length - edits.length,
    };
}
