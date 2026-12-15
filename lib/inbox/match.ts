import type { InboxEmail } from "./types";

/*
 * Which of the user's applications an email is about: the company first
 * (sender domain, sender name, subject, text), then the job title when the
 * company has several jobs on the board.
 */

export type JobLite = {
    id: number;
    company: string;
    position: string;
    status: string;
    interviewDate: Date | null;
};

export type Match = { job: JobLite; score: number; ambiguous: boolean };

// Recruiting tools and job sites send on behalf of companies: their domains say nothing.
const ATS = new Set(["personio", "greenhouse", "lever", "workday", "myworkday", "myworkdayjobs", "smartrecruiters", "join", "softgarden", "onlyfy", "recruitee", "workable", "bamboohr", "successfactors", "sapsf", "taleo", "icims", "jobvite", "ashbyhq", "ashby", "teamtailor", "rexx", "dvinci", "d-vinci", "umantis", "haufe", "concludis", "jobylon", "pinpoint", "breezy", "zohorecruit", "stepstone", "linkedin", "indeed", "xing", "glassdoor", "kununu", "arbeitnow", "jobs", "careers", "career", "karriere", "recruiting", "recruitment", "talent", "hr", "bewerbung", "noreply", "no-reply", "mail", "email", "e", "www", "notifications?", "info", "de", "com", "io", "net", "org", "eu", "co", "uk", "ch", "at", "app"]);

const LEGAL = /\b(?:gmbh|mbh|ag|se|kg|kgaa|co|ug|haftungsbeschränkt|ohg|gbr|ev|e\.v|inc|ltd|llc|plc|corp|corporation|company|group|gruppe|holding|deutschland|germany|europe|international|the|und|and)\b/g;
// Words too common in company names to identify one on their own.
const GENERIC = new Set(["software", "solutions", "solution", "technologies", "technology", "tech", "services", "service", "consulting", "digital", "systems", "system", "data", "global", "partners", "labs", "studio", "media", "network", "networks", "energy", "health", "bank", "capital", "it", "ai", "online", "management", "engineering", "industries", "robotics", "automation"]);

const fold = (s: string) =>
    s
        .toLowerCase()
        .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
        .normalize("NFKD")
        .replace(/[̀-ͯ]/g, "");

function companyParts(company: string) {
    const cleaned = fold(company).replace(/\([^)]*\)/g, " ").replace(/[^a-z0-9& ]+/g, " ").replace(LEGAL, " ").replace(/\s+/g, " ").trim();
    const tokens = cleaned.split(" ").filter((t) => t.length >= 3);
    return {
        phrase: cleaned,
        key: cleaned.replace(/[^a-z0-9]/g, ""),
        distinctive: tokens.filter((t) => t.length >= 4 && !GENERIC.has(t)),
    };
}

function titleTokens(position: string) {
    return fold(position)
        .replace(/\((?:m|w|f|d|x|i|div|all genders?)[^)]*\)/g, " ")
        .replace(/[^a-z0-9+#]+/g, " ")
        .split(" ")
        .filter((t) => t.length >= 3 && !["und", "and", "the", "for", "mit", "all", "genders"].includes(t));
}

function hostLabels(address: string) {
    const host = fold(address.split("@")[1] ?? "");
    return host
        .split(".")
        .flatMap((label) => [label, label.replace(/-/g, "")])
        .filter((label) => label.length >= 3 && !ATS.has(label));
}

const has = (haystack: string, needle: string) => needle.length >= 3 && new RegExp(`(?:^|[^a-z0-9])${needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:$|[^a-z0-9])`).test(haystack);

function scoreJob(email: { name: string; labels: string[]; subject: string; body: string; flatBody: string; flatSubject: string }, job: JobLite) {
    const c = companyParts(job.company);
    if (!c.key) return { company: 0, title: 0 };

    let company = 0;
    // Sender domain: jobs.quantum-systems.com, quantum-systems.jobs.personio.de
    if (email.labels.some((l) => l === c.key || (c.key.length >= 5 && (l.startsWith(c.key) || c.key.startsWith(l) && l.length >= 5)))) company += 6;
    // Sender name: "Quantum-Systems Recruiting", "Team Talent | ACME"
    const name = fold(email.name).replace(/[^a-z0-9& ]+/g, " ");
    if (has(name, c.phrase) || name.replace(/[^a-z0-9]/g, "").includes(c.key)) company += 5;
    else if (c.distinctive.some((t) => has(name, t))) company += 3;
    // Subject and text
    if (has(email.subject, c.phrase) || (c.key.length >= 5 && email.flatSubject.includes(c.key))) company += 4;
    else if (c.distinctive.some((t) => has(email.subject, t))) company += 2;
    if (has(email.body, c.phrase) || (c.key.length >= 6 && email.flatBody.includes(c.key))) company += 3;
    else if (c.distinctive.some((t) => has(email.body, t))) company += 1;

    const tokens = titleTokens(job.position);
    const text = `${email.subject} ${email.body}`;
    const phrase = tokens.join(" ");
    let title = 0;
    if (phrase && text.includes(phrase)) title = 4;
    else if (tokens.length) title = (3 * tokens.filter((t) => has(text, t)).length) / tokens.length;

    return { company, title };
}

/** The best matching job, or null when no job's company shows up in the email. */
export function matchJob(email: InboxEmail, jobs: JobLite[], { titleOnly = false } = {}): Match | null {
    const body = fold(email.text.slice(0, 4_000)).replace(/[^a-z0-9&+# ]+/g, " ").replace(/\s+/g, " ");
    const subject = fold(email.subject).replace(/[^a-z0-9&+# ]+/g, " ").replace(/\s+/g, " ");
    const prepared = {
        name: email.fromName,
        labels: hostLabels(email.fromAddress),
        subject,
        body,
        flatSubject: subject.replace(/[^a-z0-9]/g, ""),
        flatBody: body.replace(/[^a-z0-9]/g, ""),
    };

    const scored = jobs
        .map((job) => ({ job, ...scoreJob(prepared, job) }))
        // At least one clear sign of the company (domain, sender name or subject).
        .filter((s) => s.company >= 3)
        .map((s) => ({ ...s, total: s.company + s.title }))
        .sort((a, b) => b.total - a.total);

    if (!scored.length) {
        if (!titleOnly) return null;
        // Job sites' confirmations often don't name the company ("deine Bewerbung als
        // Frontend Developer ist raus"): then an exact job title that only one job has will do.
        const byTitle = jobs.map((job) => ({ job, ...scoreJob(prepared, job) })).filter((s) => s.title >= 4);
        return byTitle.length === 1 ? { job: byTitle[0].job, score: 4, ambiguous: false } : null;
    }
    const [best, second] = scored;
    // Two jobs at the same company and the title doesn't decide: let the user pick.
    const ambiguous = Boolean(second && second.company === best.company && best.title - second.title < 1.5);
    return { job: best.job, score: Math.round(best.total), ambiguous };
}
