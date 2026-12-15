import { NextResponse } from "next/server";

import { prisma } from "@/lib/prisma";
import { getAuthedUser } from "@/lib/auth-user";
import { consumeUserQuota } from "@/lib/auth/rate-limit";
import { listAccounts, providerConfigured } from "@/lib/mail/accounts";
import { pendingSuggestions } from "@/lib/inbox/store";
import { syncInbox } from "@/lib/inbox/sync";
import { parseJson, tooManyRequests, unauthorized, withErrorHandling } from "@/lib/api/server";

/*
 * Status updates from the user's inboxes.
 *   GET  -> { accounts, suggestions, jobs }   (jobs: for "which application is this?")
 *   POST { auto? } -> check the mailboxes now, then the same as GET plus { result }
 */

async function state(userId: string) {
    const [accounts, suggestions, jobs] = await Promise.all([
        listAccounts(userId),
        pendingSuggestions(userId),
        prisma.job.findMany({
            where: { userId },
            select: { id: true, company: true, position: true, status: true },
            orderBy: { updatedAt: "desc" },
            take: 200,
        }),
    ]);
    return {
        accounts: accounts.map((a) => ({
            id: a.id,
            provider: a.provider,
            email: a.email,
            inboxSyncAt: a.inboxSyncAt ? new Date(a.inboxSyncAt).toISOString() : null,
            inboxError: a.inboxError,
        })),
        available: { gmail: providerConfigured("gmail"), outlook: providerConfigured("outlook") },
        suggestions,
        jobs,
    };
}

export const GET = withErrorHandling(async () => {
    const user = await getAuthedUser();
    if (!user) return unauthorized();
    return NextResponse.json(await state(user.id));
});

export const POST = withErrorHandling(async (request) => {
    const user = await getAuthedUser();
    if (!user) return unauthorized();

    const body = (await parseJson(request).catch(() => ({}))) as { auto?: unknown };
    const auto = body?.auto === true;

    if (!auto && !(await consumeUserQuota("inbox-sync", user.id))) {
        return tooManyRequests("You've checked your inbox a lot in a short time. Wait a few minutes.");
    }

    const result = await syncInbox(user.id, { auto });
    return NextResponse.json({ ...(await state(user.id)), result });
});
