import { NextResponse } from "next/server";

import { getAuthedUser } from "@/lib/auth-user";
import { acceptSuggestion, dismissSuggestion, SuggestionError } from "@/lib/inbox/store";
import { apiError, badRequest, parseJson, unauthorized, withErrorHandling } from "@/lib/api/server";

/** PATCH { action: "accept" | "dismiss", jobId?, interviewDate?, interviewTime? } */
export const PATCH = withErrorHandling(async (request: Request, context: { params: Promise<{ id: string }> }) => {
    const user = await getAuthedUser();
    if (!user) return unauthorized();

    const id = Number((await context.params).id);
    if (!Number.isInteger(id) || id <= 0) return badRequest("Invalid suggestion.");

    const body = (await parseJson(request)) as {
        action?: unknown;
        jobId?: unknown;
        interviewDate?: unknown;
        interviewTime?: unknown;
        newJob?: { company?: unknown; position?: unknown };
    };

    try {
        if (body?.action === "dismiss") {
            await dismissSuggestion(user.id, id);
            return NextResponse.json({ ok: true });
        }
        if (body?.action === "accept") {
            const jobId = body.jobId === undefined || body.jobId === null ? undefined : Number(body.jobId);
            if (jobId !== undefined && (!Number.isInteger(jobId) || jobId <= 0)) return badRequest("Invalid application.");
            const result = await acceptSuggestion(user.id, id, {
                jobId,
                interviewDate: typeof body.interviewDate === "string" && body.interviewDate ? body.interviewDate : undefined,
                interviewTime: typeof body.interviewTime === "string" && body.interviewTime ? body.interviewTime : undefined,
                newJob:
                    body.newJob && typeof body.newJob === "object"
                        ? { company: String(body.newJob.company ?? ""), position: String(body.newJob.position ?? "") }
                        : undefined,
            });
            return NextResponse.json({ ok: true, ...result });
        }
        return badRequest("Unknown action.");
    } catch (error) {
        if (error instanceof SuggestionError) return apiError(error.message, error.status);
        throw error;
    }
});
