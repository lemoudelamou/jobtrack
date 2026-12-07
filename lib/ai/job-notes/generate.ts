import { GoogleGenAI, ThinkingLevel } from "@google/genai";

import type { JobAdNotes } from "./types";

/*
 * "Key points from the ad": one Gemini call turns the saved ad text into
 * short notes. Everything must come from the ad. Checked afterwards:
 *   - a note may not contain numbers the ad doesn't (salary, years, hours…);
 *   - tech names must appear in the ad.
 */

const MODEL = process.env.GEMINI_MODEL || "gemini-3.6-flash";
const FALLBACK_MODEL = process.env.GEMINI_FALLBACK_MODEL || "gemini-flash-latest";
const AD_CHARS = 14_000;
const REQUEST_TIMEOUT_MS = 45_000;

export class AdNotesError extends Error {
    constructor(
        message: string,
        readonly status = 422,
    ) {
        super(message);
    }
}

let genai: GoogleGenAI | null = null;

const list = (description: string, maxItems: number) => ({
    type: "array",
    description,
    maxItems,
    items: { type: "string" },
});

const schema = {
    type: "object",
    properties: {
        adLanguage: { type: "string", description: "Language the ad is written in, in English (e.g. German)." },
        summary: { type: "string", description: "1-2 sentences: what the role is and what the team/company does." },
        facts: {
            type: "object",
            properties: {
                contract: { type: "string", description: "e.g. Permanent, full-time / Fixed-term 2 years / Working student. Empty if not stated." },
                workMode: { type: "string", description: "Remote / Hybrid (2 days office) / On-site + office city. Empty if not stated." },
                level: { type: "string", description: "Junior / Mid / Senior / Lead, or years of experience asked. Empty if not stated." },
                hours: { type: "string", description: "Weekly hours or part-time %. Empty if not stated." },
                start: { type: "string", description: "Start date. Empty if not stated." },
                salary: { type: "string", description: "Salary or pay band exactly as the ad gives it. Empty if not stated." },
            },
            required: ["contract", "workMode", "level", "hours", "start", "salary"],
        },
        responsibilities: list("Main tasks, most important first, each under 15 words.", 6),
        mustHave: list("Required qualifications/skills, each under 15 words.", 8),
        niceToHave: list("Optional/'a plus' qualifications, each under 15 words.", 6),
        techStack: list("Tools, languages, frameworks named in the ad, exactly as written.", 15),
        languages: list("Spoken languages and level asked, e.g. 'German C1 (required)'.", 4),
        benefits: list("Most useful benefits, each under 10 words.", 6),
        howToApply: list("Deadline, documents to send, contact person, reference number, salary expectation request.", 5),
        worthNoting: list("Easy-to-miss conditions: travel, shifts, on-call, security clearance, driving licence, relocation, visa/work permit, probation, citizenship.", 5),
    },
    required: [
        "adLanguage", "summary", "facts", "responsibilities", "mustHave", "niceToHave",
        "techStack", "languages", "benefits", "howToApply", "worthNoting",
    ],
};

function prompt(ad: string, job: { position: string; company: string }) {
    return `Make short, scannable notes from this job ad for a job seeker.

RULES
- Use only what the ad says. Never guess or add typical requirements. If the ad doesn't say something, leave it empty.
- Write the notes in English, but keep tool, product and certificate names exactly as in the ad.
- Keep numbers (salary, hours, years, dates) exactly as the ad gives them, in digits only if the ad uses digits.
- Each point goes in one list only: a benefit is not also "worth noting". Leave "worthNoting" empty unless the ad has a real condition or catch.
- Merge duplicates. Skip generic phrases ("team player", "dynamic environment") unless the ad stresses them.

JOB: ${job.position} at ${job.company}

AD
${ad.slice(0, AD_CHARS)}`;
}

/* ----------------------------- checking ----------------------------- */

const norm = (t: string) => t.toLowerCase().replace(/\s+/g, " ").trim();
const NUMBER = /\d+(?:[.,]\d+)*/g;

const unpad = (d: string) => d.replace(/^0+(?=\d)/, "");

/** All numbers in the ad, whole ("45.000" -> 45000) and by part ("01.12.2026" -> 1, 12, 2026). */
function adNumbers(ad: string) {
    const set = new Set<string>();
    for (const n of ad.match(NUMBER) ?? []) {
        set.add(unpad(n.replace(/[.,]/g, "")));
        for (const part of n.split(/[.,]/)) if (part) set.add(unpad(part));
    }
    return set;
}

/** Every number in the note must come from the ad. */
function numbersInAd(note: string, known: Set<string>) {
    return (note.match(NUMBER) ?? []).every(
        (n) => known.has(unpad(n.replace(/[.,]/g, ""))) || n.split(/[.,]/).every((part) => !part || known.has(unpad(part))),
    );
}

const keyWords = (t: string) => new Set(norm(t).split(/[^\p{L}\p{N}+#]+/u).filter((w) => w.length >= 4));

/** True if most of this item's words already appear in one of the other items. */
function repeats(item: string, others: string[]) {
    const words = keyWords(item);
    if (!words.size) return false;
    return others.some((other) => {
        const o = keyWords(other);
        return [...words].filter((w) => o.has(w)).length / words.size >= 0.4;
    });
}

function strings(value: unknown, max: number) {
    return (Array.isArray(value) ? value : [])
        .map((v) => String(v ?? "").trim())
        .filter(Boolean)
        .slice(0, max);
}

/* ------------------------------ generate ------------------------------ */

export async function makeAdNotes(ad: string, job: { position: string; company: string }): Promise<JobAdNotes> {
    if (!process.env.GEMINI_API_KEY) throw new AdNotesError("AI isn't set up for this app (GEMINI_API_KEY).", 503);
    genai ??= new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

    let raw = "";
    const waits = [0, 2000]; // second try on the fallback model
    for (let attempt = 0; ; attempt++) {
        try {
            if (waits[attempt]) await new Promise((resolve) => setTimeout(resolve, waits[attempt]));
            const response = await genai.models.generateContent({
                model: attempt === waits.length - 1 ? FALLBACK_MODEL : MODEL,
                contents: prompt(ad, job),
                config: {
                    temperature: 0.1,
                    responseMimeType: "application/json",
                    responseJsonSchema: schema,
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
            if (overloaded) throw new AdNotesError("Google's AI is overloaded right now. Try again in a minute or two.", 503);
            if (/429|RESOURCE_EXHAUSTED|quota/i.test(text)) {
                throw new AdNotesError("The AI is busy right now (free-tier limit). Try again in a minute.", 429);
            }
            console.error("[job-notes] Gemini failed:", error);
            const detail = process.env.NODE_ENV === "production" ? "" : ` (${text.slice(0, 300)})`;
            throw new AdNotesError(`The AI didn't answer. Try again in a moment.${detail}`, 502);
        }
    }

    let data: Record<string, unknown>;
    try {
        data = JSON.parse(raw);
    } catch {
        throw new AdNotesError("The AI's answer couldn't be read. Try again.", 502);
    }

    const adNorm = norm(ad);
    const known = adNumbers(ad);
    const ok = (s: string) => numbersInAd(s, known);
    const items = (key: string, max: number) => strings(data[key], max).filter(ok);
    const facts = (data.facts ?? {}) as Record<string, unknown>;
    const fact = (key: string) => {
        const value = String(facts[key] ?? "").trim();
        return value && ok(value) && !/^(not (stated|specified|mentioned)|n\/a|none|unknown|-)$/i.test(value) ? value : "";
    };

    const notes: JobAdNotes = {
        adLanguage: String(data.adLanguage ?? "").trim(),
        summary: ok(String(data.summary ?? "")) ? String(data.summary ?? "").trim() : "",
        facts: {
            contract: fact("contract"),
            workMode: fact("workMode"),
            level: fact("level"),
            hours: fact("hours"),
            start: fact("start"),
            salary: fact("salary"),
        },
        responsibilities: items("responsibilities", 6),
        mustHave: items("mustHave", 8),
        niceToHave: items("niceToHave", 6),
        // Names must be in the ad as written.
        techStack: [...new Set(strings(data.techStack, 15).filter((t) => adNorm.includes(norm(t))))],
        languages: items("languages", 4),
        benefits: items("benefits", 6),
        howToApply: items("howToApply", 5),
        worthNoting: [],
    };
    // "Worth noting" is for catches, not a second copy of a benefit or requirement.
    const elsewhere = [...notes.benefits, ...notes.mustHave, ...notes.niceToHave, ...notes.responsibilities, ...notes.howToApply];
    notes.worthNoting = items("worthNoting", 5).filter((item) => !repeats(item, elsewhere));

    const filled =
        notes.summary ||
        notes.responsibilities.length ||
        notes.mustHave.length ||
        Object.values(notes.facts).some(Boolean);
    if (!filled) throw new AdNotesError("The AI couldn't find job details in the saved ad text. Paste the full ad and try again.", 422);

    return notes;
}
