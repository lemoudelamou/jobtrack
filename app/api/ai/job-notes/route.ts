import { NextResponse } from "next/server";

import { prisma } from "@/lib/prisma";
import { getAuthedUser } from "@/lib/auth-user";
import { consumeUserQuota, refundUserQuota } from "@/lib/auth/rate-limit";
import { ImportError, importJobFromUrl } from "@/lib/job-import";
import { AdNotesError, makeAdNotes } from "@/lib/ai/job-notes/generate";
import { getAdText, getSavedAdNotes, saveAdNotes, setAdText } from "@/lib/ai/job-notes/store";
import { adNotesAsText } from "@/lib/ai/job-notes/types";
import { quickNotes } from "@/lib/job-notes/rules";
import { apiError, badRequest, notFound, parseJson, tooManyRequests, unauthorized, withErrorHandling } from "@/lib/api/server";

/*
 * Key points from the job ad.
 *   GET    ?jobId           -> { quick, saved, hasAd, hasLink }
 *          quick = notes made by rules (lib/job-notes/rules), instant, no AI;
 *          saved = the AI version, if the user asked for one.
 *   POST   { jobId, regenerate? } -> { saved }             ("Improve with AI")
 *   PUT    { jobId, text } | { jobId, fromLink: true }  -> { chars }   (sets the ad text)
 *   PATCH  { jobId, version: "quick" | "ai" } -> { notes }  (appends to "Notes")
 */

const MIN_AD_CHARS = 200;
const MAX_AD_CHARS = 20_000;
const NOTES_MARKER = "Key points from the ad";
const MAX_NOTES_CHARS = 5_000; // same limit as the job form

async function loadJob(userId: string, rawId: unknown) {
    const id = Number(rawId);
    if (!Number.isInteger(id) || id <= 0) return null;
    return prisma.job.findFirst({ where: { id, userId } });
}

export const GET = withErrorHandling(async (request) => {
    const user = await getAuthedUser();
    if (!user) return unauthorized();

    const job = await loadJob(user.id, new URL(request.url).searchParams.get("jobId"));
    if (!job) return notFound("Job not found.");

    const ad = await getAdText(job.id);
    const hasAd = Boolean(ad && ad.length >= MIN_AD_CHARS);
    const saved = await getSavedAdNotes(job.id, ad);
    const quick = hasAd && ad ? quickNotes(ad, { position: job.position }) : null;
    return NextResponse.json({ quick, saved, hasAd, hasLink: Boolean(job.jobUrl) });
});

export const POST = withErrorHandling(async (request) => {
    const user = await getAuthedUser();
    if (!user) return unauthorized();

    const body = (await parseJson(request)) as { jobId?: unknown; regenerate?: unknown };
    const job = await loadJob(user.id, body?.jobId);
    if (!job) return notFound("Job not found.");

    const ad = await getAdText(job.id);
    if (!ad || ad.length < MIN_AD_CHARS) return badRequest("There's no ad text for this job yet. Paste the ad first.");

    if (body.regenerate !== true) {
        const saved = await getSavedAdNotes(job.id, ad);
        if (saved && !saved.outdated) return NextResponse.json({ saved });
    }

    if (!(await consumeUserQuota("job-notes", user.id))) {
        return tooManyRequests("You've made a lot of notes in a short while. Wait a few minutes and try again.");
    }

    try {
        const data = await makeAdNotes(ad, { position: job.position, company: job.company });
        const generatedAt = await saveAdNotes(job.id, data, ad);
        return NextResponse.json({ saved: { data, generatedAt: generatedAt.toISOString(), outdated: false } });
    } catch (error) {
        if (error instanceof AdNotesError) {
            // Google overloaded or rate-limited: not the user's fault, don't count it.
            if (error.status === 503 || error.status === 429) await refundUserQuota("job-notes", user.id);
            return apiError(error.message, error.status);
        }
        throw error;
    }
});

export const PUT = withErrorHandling(async (request) => {
    const user = await getAuthedUser();
    if (!user) return unauthorized();

    const body = (await parseJson(request)) as { jobId?: unknown; text?: unknown; fromLink?: unknown };
    const job = await loadJob(user.id, body?.jobId);
    if (!job) return notFound("Job not found.");

    if (body.fromLink === true) {
        if (!job.jobUrl) return badRequest("This job has no link saved.");
        if (!(await consumeUserQuota("job-import", user.id))) {
            return tooManyRequests("You've read a lot of links in a short time. Wait a few minutes and try again.");
        }
        try {
            const result = await importJobFromUrl(job.jobUrl, {
                allowAi: () => consumeUserQuota("job-import-ai", user.id),
            });
            const text = result.fields.description?.trim() ?? "";
            if (text.length < MIN_AD_CHARS) {
                return apiError("That page doesn't share its ad text with other apps. Open the listing, copy the ad and paste it here.", 422);
            }
            await setAdText(job.id, text.slice(0, MAX_AD_CHARS), result.source);
            return NextResponse.json({ chars: text.length });
        } catch (error) {
            if (error instanceof ImportError) {
                return apiError(`${error.message.replace(/ Fill the form in by hand[^.]*\.?| or fill the form in by hand/gi, "")} You can paste the ad text instead.`.trim(), error.status);
            }
            throw error;
        }
    }

    const text = typeof body.text === "string" ? body.text.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim() : "";
    if (text.length < MIN_AD_CHARS) return badRequest("That's too short for a job ad. Paste the whole ad text.");
    await setAdText(job.id, text.slice(0, MAX_AD_CHARS), "pasted");
    return NextResponse.json({ chars: text.length });
});

export const PATCH = withErrorHandling(async (request) => {
    const user = await getAuthedUser();
    if (!user) return unauthorized();

    const body = (await parseJson(request)) as { jobId?: unknown; version?: unknown };
    const job = await loadJob(user.id, body?.jobId);
    if (!job) return notFound("Job not found.");

    let data;
    if (body.version === "ai") {
        data = (await getSavedAdNotes(job.id, null))?.data;
        if (!data) return badRequest("There are no AI notes for this job yet.");
    } else {
        const ad = await getAdText(job.id);
        if (!ad || ad.length < MIN_AD_CHARS) return badRequest("There's no ad text for this job yet.");
        data = quickNotes(ad, { position: job.position });
    }

    const current = job.notes?.trim() ?? "";
    if (current.includes(NOTES_MARKER)) {
        // Never rewrite what the user typed around an earlier copy.
        return apiError("They're already in your notes. To refresh them, delete that part of your notes first.", 409);
    }

    const block = adNotesAsText(data);
    const notes = current ? `${current}\n\n${block}` : block;
    if (notes.length > MAX_NOTES_CHARS) {
        return badRequest("Your notes would get too long (5,000 characters max). Shorten them first.");
    }

    await prisma.job.update({ where: { id: job.id }, data: { notes } });
    return NextResponse.json({ notes });
});
