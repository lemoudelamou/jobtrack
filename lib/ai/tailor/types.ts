/** Shapes shared by the tailoring API and the job page. */

export type CvEntry = {
    /** e.g. "Frontend Developer" or "B.Sc. Computer Science" */
    title: string;
    /** Company, school or project name. */
    organisation?: string;
    period?: string;
    location?: string;
    /** Bullet points, copied word for word from the CV. */
    bullets: string[];
};

export type CvStructure = {
    name?: string;
    headline?: string;
    contact: string[];
    summary?: string;
    experience: CvEntry[];
    education: CvEntry[];
    projects: CvEntry[];
    skills: string[];
    languages: string[];
    other: Array<{ heading: string; items: string[] }>;
};

export type CvEdit = {
    id: string;
    /** Exact text from the CV (checked on the server). */
    original: string;
    suggested: string;
    why: string;
    /** Job keywords this edit brings in (all supported by the CV). */
    keywords: string[];
};

export type CvGap = { requirement: string; advice: string };

export type TailoredCv = {
    cv: CvStructure;
    summary: { original?: string; suggested: string; why: string };
    edits: CvEdit[];
    skillsToLead: string[];
    gaps: CvGap[];
    /** Edits the AI proposed that weren't found in the CV, so were dropped. */
    droppedEdits: number;
};

export type SavedTailoring = {
    data: TailoredCv;
    generatedAt: string;
    outdated: { job: boolean; cv: boolean };
};
