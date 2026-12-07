import { prisma } from "@/lib/prisma";
import { jobFingerprint } from "@/lib/ai/insights/store";
import type { SavedTailoring, TailoredCv } from "./types";

/* Saved tailoring per application (table "JobCvTailoring"), raw SQL like JobInsight. */

type JobFields = Parameters<typeof jobFingerprint>[0] & { id: number };

export async function getSavedTailoring(job: JobFields, resumeUpdatedAt: Date | null): Promise<SavedTailoring | null> {
    let rows: Array<{ data: string; jobHash: string; resumeAt: Date; updatedAt: Date }> = [];
    try {
        rows = await prisma.$queryRaw<typeof rows>`
            SELECT data, "jobHash", "resumeAt", "updatedAt" FROM "JobCvTailoring" WHERE "jobId" = ${job.id} LIMIT 1
        `;
    } catch (error) {
        console.error("[tailor] reading saved tailoring failed (migration applied?):", error instanceof Error ? error.message : error);
    }
    const row = rows[0];
    if (!row) return null;

    let data: TailoredCv;
    try {
        data = JSON.parse(row.data) as TailoredCv;
    } catch {
        return null;
    }

    return {
        data,
        generatedAt: row.updatedAt.toISOString(),
        outdated: {
            job: row.jobHash !== jobFingerprint(job),
            cv: Boolean(resumeUpdatedAt && resumeUpdatedAt.getTime() > row.resumeAt.getTime()),
        },
    };
}

export async function saveTailoring(job: JobFields, data: TailoredCv, resumeUpdatedAt: Date) {
    // A failed save shouldn't throw away a finished (paid-for) AI answer.
    let rows: Array<{ updatedAt: Date }> = [];
    try {
        rows = await prisma.$queryRaw<typeof rows>`
        INSERT INTO "JobCvTailoring" ("jobId", data, "jobHash", "resumeAt", "updatedAt")
        VALUES (${job.id}, ${JSON.stringify(data)}, ${jobFingerprint(job)}, ${resumeUpdatedAt}, now())
        ON CONFLICT ("jobId") DO UPDATE
            SET data = EXCLUDED.data, "jobHash" = EXCLUDED."jobHash",
                "resumeAt" = EXCLUDED."resumeAt", "updatedAt" = now()
        RETURNING "updatedAt"
        `;
    } catch (error) {
        console.error("[tailor] saving failed (migration applied?):", error instanceof Error ? error.message : error);
    }
    return rows[0]?.updatedAt ?? new Date();
}
