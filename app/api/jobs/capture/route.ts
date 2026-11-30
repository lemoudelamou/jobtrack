import { NextResponse } from "next/server";
import { z } from "zod";

import { prisma } from "@/lib/prisma";
import { getValidSession } from "@/lib/auth/session";
import { consumeUserQuota } from "@/lib/auth/rate-limit";
import { canonicalJobUrl } from "@/lib/job-url";
import { badRequest, parseJson, tooManyRequests, unauthorized, withErrorHandling, zodErrorMessage } from "@/lib/api/server";

/*
 * "Save to JobTrack": the browser button sends a job ad it read from the
 * page the user is looking at. Nothing is saved without the user pressing
 * Save on the /save page.
 */

async function findExisting(userId: string, url: string | null) {
    if (!url) return null;
    return prisma.job.findFirst({
        where: { userId, jobUrl: url },
        select: { id: true, position: true, company: true, status: true },
    });
}

/** GET /api/jobs/capture?url=… -> is this job already on the board? */
export const GET = withErrorHandling(async (request) => {
    const session = await getValidSession();
    if (!session?.user?.id) return unauthorized();

    const raw = new URL(request.url).searchParams.get("url") ?? "";
    const existing = await findExisting(session.user.id, canonicalJobUrl(raw));
    return NextResponse.json({ existing });
});

const text = (max: number) =>
    z.preprocess((v) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ") : v), z.string().max(max));

const schema = z.object({
    position: text(200).pipe(z.string().min(1, "Add the job title.")),
    company: text(200).pipe(z.string().min(1, "Add the company.")),
    location: text(200).pipe(z.string().min(1, "Add the location.")),
    jobUrl: z.string().trim().max(2000),
    salary: text(100).optional(),
    description: z.string().max(40_000).optional(),
    source: z.string().trim().max(40).optional(),
});

/** POST: create the job (Wishlist) and keep the ad text for AI insights. */
export const POST = withErrorHandling(async (request) => {
    const session = await getValidSession();
    if (!session?.user?.id) return unauthorized();
    const userId = session.user.id;

    if (!(await consumeUserQuota("job-capture", userId))) {
        return tooManyRequests("You've saved a lot of jobs in a short time. Wait a few minutes and try again.");
    }

    const parsed = schema.safeParse(await parseJson(request));
    if (!parsed.success) return badRequest(zodErrorMessage(parsed.error));
    const input = parsed.data;

    const jobUrl = canonicalJobUrl(input.jobUrl);
    if (!jobUrl) return badRequest("This page's address isn't a valid job link.");

    const existing = await findExisting(userId, jobUrl);
    if (existing) return NextResponse.json({ job: existing, duplicate: true });

    const description = input.description?.replace(/\n{3,}/g, "\n\n").trim();

    const job = await prisma.$transaction(async (tx) => {
        const created = await tx.job.create({
            data: {
                userId,
                status: "Wishlist",
                position: input.position,
                company: input.company,
                location: input.location,
                jobUrl,
                salary: input.salary || null,
                appliedDate: new Date(),
            },
            select: { id: true, position: true, company: true, status: true },
        });
        if (description) {
            await tx.$executeRaw`
                INSERT INTO "JobPosting" ("jobId", description, source)
                VALUES (${created.id}, ${description}, ${input.source ?? ""})
            `;
        }
        return created;
    });

    return NextResponse.json({ job, duplicate: false }, { status: 201 });
});
