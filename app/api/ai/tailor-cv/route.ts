import { NextResponse } from "next/server";

import { prisma } from "@/lib/prisma";
import { getAuthedUser } from "@/lib/auth-user";
import { consumeUserQuota, refundUserQuota } from "@/lib/auth/rate-limit";
import { TailorError, tailorCv } from "@/lib/ai/tailor/generate";
import { getSavedTailoring, saveTailoring } from "@/lib/ai/tailor/store";
import { apiError, badRequest, notFound, parseJson, tooManyRequests, unauthorized, withErrorHandling } from "@/lib/api/server";

async function loadJob(userId: string, rawId: unknown) {
    const id = Number(rawId);
    if (!Number.isInteger(id) || id <= 0) return null;
    return prisma.job.findFirst({ where: { id, userId } });
}

async function loadResume(userId: string) {
    return prisma.resume.findUnique({ where: { userId }, select: { text: true, updatedAt: true } });
}

/** GET /api/ai/tailor-cv?jobId=1 -> saved tailoring, never calls the AI. */
export const GET = withErrorHandling(async (request) => {
    const user = await getAuthedUser();
    if (!user) return unauthorized();

    const job = await loadJob(user.id, new URL(request.url).searchParams.get("jobId"));
    if (!job) return notFound("Job not found.");

    const resume = await prisma.resume.findUnique({ where: { userId: user.id }, select: { updatedAt: true } });
    const saved = await getSavedTailoring(job, resume?.updatedAt ?? null);
    return NextResponse.json({ saved, hasCv: Boolean(resume) });
});

/** POST { jobId, regenerate? } -> saved tailoring, generated only when missing or asked for. */
export const POST = withErrorHandling(async (request) => {
    const user = await getAuthedUser();
    if (!user) return unauthorized();

    const body = await parseJson(request);
    if (typeof body !== "object" || body === null || !("jobId" in body)) return badRequest("Invalid request body.");

    const job = await loadJob(user.id, body.jobId);
    if (!job) return notFound("Job not found.");

    const resume = await loadResume(user.id);
    if (!resume?.text?.trim()) return badRequest("Upload your CV first (on the job radar or in AI insights).");

    const regenerate = "regenerate" in body && body.regenerate === true;
    if (!regenerate) {
        const saved = await getSavedTailoring(job, resume.updatedAt);
        if (saved) return NextResponse.json({ saved });
    }

    if (!(await consumeUserQuota("cv-tailor", user.id))) {
        return tooManyRequests("You've tailored your CV several times in a short while. Wait a few minutes and try again.");
    }

    const posting = (
        await prisma.$queryRaw<Array<{ description: string }>>`
            SELECT description FROM "JobPosting" WHERE "jobId" = ${job.id} LIMIT 1
        `.catch(() => [])
    )[0]?.description;

    try {
        const data = await tailorCv(resume.text, {
            position: job.position,
            company: job.company,
            location: job.location,
            jobUrl: job.jobUrl,
            description: posting,
        });

        if (data.edits.length === 0 && !data.summary.suggested) {
            return apiError("The AI didn't find changes it could support from your CV. Try again, or add the job's ad text.", 422);
        }

        const generatedAt = await saveTailoring(job, data, resume.updatedAt);
        return NextResponse.json({
            saved: { data, generatedAt: generatedAt.toISOString(), outdated: { job: false, cv: false } },
        });
    } catch (error) {
        if (error instanceof TailorError) {
            // Google overloaded or rate-limited: not the user's fault, don't count it.
            if (error.status === 503 || error.status === 429) await refundUserQuota("cv-tailor", user.id);
            return apiError(error.message, error.status);
        }
        throw error;
    }
});
