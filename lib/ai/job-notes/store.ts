import { createHash } from "node:crypto";

import { prisma } from "@/lib/prisma";
import type { JobAdNotes, SavedAdNotes } from "./types";

/* Saved ad notes per application (table "JobAdNotes"), raw SQL like the other AI stores. */

export function adFingerprint(description: string) {
    return createHash("sha256").update(description.trim()).digest("hex");
}

export async function getAdText(jobId: number): Promise<string | null> {
    try {
        const rows = await prisma.$queryRaw<Array<{ description: string }>>`
            SELECT description FROM "JobPosting" WHERE "jobId" = ${jobId} LIMIT 1
        `;
        return rows[0]?.description?.trim() || null;
    } catch {
        return null;
    }
}

export async function setAdText(jobId: number, description: string, source: string) {
    await prisma.$executeRaw`
        INSERT INTO "JobPosting" ("jobId", description, source)
        VALUES (${jobId}, ${description}, ${source})
        ON CONFLICT ("jobId") DO UPDATE SET description = EXCLUDED.description, source = EXCLUDED.source
    `;
}

export async function getSavedAdNotes(jobId: number, description: string | null): Promise<SavedAdNotes | null> {
    let rows: Array<{ data: string; adHash: string; updatedAt: Date }> = [];
    try {
        rows = await prisma.$queryRaw<typeof rows>`
            SELECT data, "adHash", "updatedAt" FROM "JobAdNotes" WHERE "jobId" = ${jobId} LIMIT 1
        `;
    } catch (error) {
        console.error("[job-notes] reading failed (migration applied?):", error instanceof Error ? error.message : error);
    }
    const row = rows[0];
    if (!row) return null;

    try {
        return {
            data: JSON.parse(row.data) as JobAdNotes,
            generatedAt: row.updatedAt.toISOString(),
            outdated: Boolean(description && adFingerprint(description) !== row.adHash),
        };
    } catch {
        return null;
    }
}

export async function saveAdNotes(jobId: number, data: JobAdNotes, description: string) {
    let rows: Array<{ updatedAt: Date }> = [];
    try {
        rows = await prisma.$queryRaw<typeof rows>`
            INSERT INTO "JobAdNotes" ("jobId", data, "adHash", "updatedAt")
            VALUES (${jobId}, ${JSON.stringify(data)}, ${adFingerprint(description)}, now())
            ON CONFLICT ("jobId") DO UPDATE
                SET data = EXCLUDED.data, "adHash" = EXCLUDED."adHash", "updatedAt" = now()
            RETURNING "updatedAt"
        `;
    } catch (error) {
        // A failed save shouldn't throw away a finished AI answer.
        console.error("[job-notes] saving failed (migration applied?):", error instanceof Error ? error.message : error);
    }
    return rows[0]?.updatedAt ?? new Date();
}
