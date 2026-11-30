import { NextResponse } from "next/server";
import { z } from "zod";

import { getValidSession } from "@/lib/auth/session";
import { consumeUserQuota } from "@/lib/auth/rate-limit";
import { ImportError, importJobFromUrl } from "@/lib/job-import";
import {
    apiError,
    badRequest,
    parseJson,
    tooManyRequests,
    unauthorized,
    withErrorHandling,
    zodErrorMessage,
} from "@/lib/api/server";

const schema = z.object({
    url: z.string().trim().min(1, "Paste a job link first.").max(2000, "That link is too long."),
});

/**
 * POST /api/jobs/import  { url }
 * -> { source, fields: { position?, company?, location?, salary? }, url }
 */
export const POST = withErrorHandling(async (request) => {
    const session = await getValidSession();
    if (!session?.user?.id) return unauthorized();

    const userId = session.user.id;

    const parsed = schema.safeParse(await parseJson(request));
    if (!parsed.success) return badRequest(zodErrorMessage(parsed.error));

    if (!(await consumeUserQuota("job-import", userId))) {
        return tooManyRequests("You've imported a lot of links in a short time. Wait a few minutes and try again.");
    }

    try {
        const result = await importJobFromUrl(parsed.data.url, {
            // The AI fallback has its own, smaller quota.
            allowAi: () => consumeUserQuota("job-import-ai", userId),
        });

        return NextResponse.json(result);
    } catch (error) {
        if (error instanceof ImportError) return apiError(error.message, error.status);
        throw error;
    }
});
