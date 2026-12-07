/** Key facts pulled out of a job ad. Empty string / empty list = the ad doesn't say. */
export type JobAdNotes = {
    /** One or two sentences: what the job is about. */
    summary: string;
    facts: {
        contract: string;
        workMode: string;
        level: string;
        hours: string;
        start: string;
        salary: string;
    };
    responsibilities: string[];
    mustHave: string[];
    niceToHave: string[];
    techStack: string[];
    languages: string[];
    benefits: string[];
    /** Deadline, documents to send, contact person, reference number… */
    howToApply: string[];
    /** Things easy to miss: travel, shifts, on-call, clearance, relocation, visa… */
    worthNoting: string[];
    /** Language the ad is written in, e.g. "German". */
    adLanguage: string;
};

export type SavedAdNotes = {
    data: JobAdNotes;
    generatedAt: string;
    /** The ad text changed since these notes were made. */
    outdated: boolean;
};

export const FACT_LABELS: Record<keyof JobAdNotes["facts"], string> = {
    contract: "Contract",
    workMode: "Work mode",
    level: "Level",
    hours: "Hours",
    start: "Start",
    salary: "Salary",
};

/** Plain-text version, for "Add to my notes". */
export function adNotesAsText(data: JobAdNotes) {
    const lines: string[] = ["Key points from the ad"];
    if (data.summary) lines.push(data.summary);
    const facts = (Object.keys(FACT_LABELS) as Array<keyof JobAdNotes["facts"]>)
        .filter((k) => data.facts[k])
        .map((k) => `${FACT_LABELS[k]}: ${data.facts[k]}`);
    if (facts.length) lines.push("", ...facts);
    const list = (title: string, items: string[]) => {
        if (items.length) lines.push("", `${title}:`, ...items.map((i) => `- ${i}`));
    };
    list("What you'd do", data.responsibilities);
    list("Must have", data.mustHave);
    list("Nice to have", data.niceToHave);
    if (data.techStack.length) lines.push("", `Tech: ${data.techStack.join(", ")}`);
    if (data.languages.length) lines.push(`Languages: ${data.languages.join(", ")}`);
    list("Benefits", data.benefits);
    list("How to apply", data.howToApply);
    list("Worth noting", data.worthNoting);
    return lines.join("\n");
}
