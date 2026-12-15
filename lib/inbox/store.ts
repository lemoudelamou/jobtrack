import { prisma } from "@/lib/prisma";

import type { StatusKind } from "./types";

export type Suggestion = {
    id: number;
    kind: StatusKind;
    jobId: number | null;
    job: { id: number; company: string; position: string; status: string } | null;
    /** Matched, but two jobs at this company fit: the user should check which. */
    unsure: boolean;
    accountEmail: string;
    fromName: string;
    fromAddress: string;
    subject: string;
    snippet: string;
    receivedAt: string;
    interviewDate: string | null; // "2026-10-28"
    interviewTime: string | null;
    interviewType: string | null;
    /** Read from the email, for "Add to board". */
    companyGuess: string;
    positionGuess: string;
};

type Row = {
    id: number; kind: StatusKind; jobId: number | null; accountEmail: string; fromName: string; fromAddress: string;
    subject: string; snippet: string; receivedAt: Date; interviewAt: Date | null; interviewTime: string | null;
    interviewType: string | null; matchScore: number; company: string | null; position: string | null; status: string | null;
    companyGuess: string; positionGuess: string;
};

export async function pendingSuggestions(userId: string): Promise<Suggestion[]> {
    let rows: Row[] = [];
    try {
        rows = await prisma.$queryRaw<Row[]>`
            SELECT s.id, s.kind, s."jobId", s."accountEmail", s."fromName", s."fromAddress", s.subject, s.snippet,
                   s."receivedAt", s."interviewAt", s."interviewTime", s."interviewType", s."matchScore",
                   s."companyGuess", s."positionGuess",
                   j.company, j.position, j.status::text AS status
            FROM "StatusSuggestion" s LEFT JOIN "Job" j ON j.id = s."jobId"
            WHERE s."userId" = ${userId} AND s.state = 'pending'
            ORDER BY s."receivedAt" DESC
            LIMIT 30
        `;
    } catch (error) {
        console.error("[inbox] reading suggestions failed (migration applied?):", error instanceof Error ? error.message : error);
    }
    return rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        jobId: r.jobId,
        job: r.jobId && r.company ? { id: r.jobId, company: r.company, position: r.position ?? "", status: r.status ?? "" } : null,
        unsure: r.matchScore < 0,
        accountEmail: r.accountEmail,
        fromName: r.fromName,
        fromAddress: r.fromAddress,
        subject: r.subject,
        snippet: r.snippet,
        receivedAt: r.receivedAt.toISOString(),
        interviewDate: r.interviewAt ? r.interviewAt.toISOString().slice(0, 10) : null,
        interviewTime: r.interviewTime,
        interviewType: r.interviewType,
        companyGuess: r.companyGuess,
        positionGuess: r.positionGuess,
    }));
}

export class SuggestionError extends Error {
    constructor(message: string, readonly status = 400) {
        super(message);
    }
}

const TARGET: Record<StatusKind, "Applied" | "Interview" | "Rejected" | "Offer"> = {
    applied: "Applied",
    interview: "Interview",
    rejected: "Rejected",
    offer: "Offer",
};

/**
 * The user confirmed: apply the change to the job they chose (or the matched one).
 * For interviews, a date (and time) given here is saved like the interview form does.
 */
export async function acceptSuggestion(
    userId: string,
    id: number,
    input: { jobId?: number; interviewDate?: string; interviewTime?: string; newJob?: { company: string; position: string } },
) {
    const rows = await prisma.$queryRaw<Array<{
        kind: StatusKind; jobId: number | null; receivedAt: Date; appliedAt: Date | null; interviewType: string | null;
        state: string; fromAddress: string;
    }>>`
        SELECT kind, "jobId", "receivedAt", "appliedAt", "interviewType", state, "fromAddress"
        FROM "StatusSuggestion" WHERE id = ${id} AND "userId" = ${userId}
    `;
    const s = rows[0];
    if (!s) throw new SuggestionError("That suggestion wasn't found.", 404);
    if (s.state !== "pending") throw new SuggestionError("That suggestion was already handled.", 409);

    const appliedDate = s.kind === "applied" ? s.receivedAt : (s.appliedAt ?? s.receivedAt);

    // "Add to board": a new application from the email.
    let jobId = input.jobId ?? s.jobId;
    if (input.newJob) {
        const company = input.newJob.company.trim().slice(0, 200);
        const position = input.newJob.position.trim().slice(0, 200);
        if (!company || !position) throw new SuggestionError("Fill in the company and the job title.");
        const created = await prisma.job.create({
            data: {
                userId,
                company,
                position,
                location: "",
                status: "Applied",
                appliedDate,
                notes: `Added from an email (${s.fromAddress}, ${appliedDate.toISOString().slice(0, 10)}).`,
            },
            select: { id: true },
        });
        jobId = created.id;
    }

    if (!jobId) throw new SuggestionError("Choose which application this email is about.");
    const job = await prisma.job.findFirst({ where: { id: jobId, userId }, select: { id: true, interviewDate: true, status: true } });
    if (!job) throw new SuggestionError("That application wasn't found.", 404);

    const data: Record<string, unknown> = { status: TARGET[s.kind] };
    // The application date comes from the emails when the job was only on the wishlist.
    if (s.kind === "applied" || job.status === "Wishlist") data.appliedDate = appliedDate;
    if (s.kind === "interview" && input.interviewDate && !job.interviewDate) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(input.interviewDate)) throw new SuggestionError("Invalid interview date.");
        if (input.interviewTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(input.interviewTime)) throw new SuggestionError("Invalid interview time.");
        data.interviewDate = new Date(`${input.interviewDate}T12:00:00.000Z`);
        data.interviewTime = input.interviewTime || null;
        if (s.interviewType) data.interviewType = s.interviewType;
    }

    await prisma.$transaction([
        prisma.job.update({ where: { id: job.id }, data }),
        prisma.$executeRaw`
            UPDATE "StatusSuggestion" SET state = 'accepted', "jobId" = ${job.id}, snippet = '', "updatedAt" = now()
            WHERE id = ${id} AND "userId" = ${userId}
        `,
    ]);
    return { jobId: job.id, status: TARGET[s.kind] };
}

export async function dismissSuggestion(userId: string, id: number) {
    // The email text isn't kept once handled; the row stays so the email isn't suggested again.
    const updated = await prisma.$executeRaw`
        UPDATE "StatusSuggestion" SET state = 'dismissed', snippet = '', "updatedAt" = now()
        WHERE id = ${id} AND "userId" = ${userId} AND state = 'pending'
    `;
    if (!updated) throw new SuggestionError("That suggestion wasn't found.", 404);
}
