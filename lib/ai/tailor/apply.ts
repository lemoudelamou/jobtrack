import type { CvEntry, TailoredCv } from "./types";

/* Applying accepted suggestions to the CV structure (shared by copy and PDF). */

function norm(text: string) {
    return text.toLowerCase().replace(/^[\s•·▪●◦\-–*]+/, "").replace(/\s+/g, " ").trim();
}

export type Choices = { summary: boolean; edits: Record<string, boolean> };

export function applyChoices(data: TailoredCv, choices: Choices) {
    const accepted = data.edits.filter((edit) => choices.edits[edit.id] !== false);
    const replace = (bullet: string) => {
        const n = norm(bullet);
        const edit = accepted.find((e) => {
            const o = norm(e.original);
            return o === n || (o.length > 20 && (n.includes(o) || o.includes(n)));
        });
        return edit ? edit.suggested : bullet;
    };
    const entries = (list: CvEntry[]) => list.map((entry) => ({ ...entry, bullets: entry.bullets.map(replace) }));

    // Skills the AI recommends leading with come first; the rest keep their order.
    const lead = data.skillsToLead;
    const rest = data.cv.skills.filter((skill) => !lead.some((l) => l.toLowerCase() === skill.toLowerCase()));

    return {
        ...data.cv,
        summary: choices.summary && data.summary.suggested ? data.summary.suggested : data.summary.original ?? data.cv.summary,
        experience: entries(data.cv.experience),
        projects: entries(data.cv.projects),
        education: entries(data.cv.education),
        skills: [...lead, ...rest],
    };
}

/** Plain-text list of the accepted changes, to paste into your own CV file. */
export function changesAsText(data: TailoredCv, choices: Choices, jobLabel: string) {
    const lines = [`CV changes for ${jobLabel}`, ""];
    if (choices.summary && data.summary.suggested) {
        lines.push("PROFILE / SUMMARY", data.summary.suggested, "");
    }
    const accepted = data.edits.filter((edit) => choices.edits[edit.id] !== false);
    if (accepted.length) {
        lines.push("BULLET POINTS");
        for (const edit of accepted) lines.push(`Replace: ${edit.original}`, `With:    ${edit.suggested}`, "");
    }
    if (data.skillsToLead.length) lines.push("SKILLS TO LIST FIRST", data.skillsToLead.join(", "), "");
    return lines.join("\n").trim();
}
