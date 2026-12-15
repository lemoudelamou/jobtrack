import { prisma } from "@/lib/prisma";
import { open, seal } from "@/lib/secret-box";

import { MailAccessError } from "./errors";
import * as google from "./google";
import * as outlook from "./outlook";

/*
 * The user's connected mailboxes (table "MailAccount"): any number of Gmail
 * and Outlook accounts, read-only. Refresh tokens are stored encrypted.
 */

export type Provider = "gmail" | "outlook";

export { MailAccessError };

export type MailAccount = {
    id: number;
    provider: Provider;
    email: string;
    lastSyncAt: Date | null;
    lastError: string | null;
    inboxSyncAt: Date | null;
    inboxError: string | null;
};

type Row = MailAccount & { refreshToken: string };

const PURPOSE: Record<Provider, string> = {
    gmail: "gmail-refresh-token",
    outlook: "outlook-refresh-token",
};

export const PROVIDER_LABEL: Record<Provider, string> = { gmail: "Gmail", outlook: "Outlook" };

export function providerConfigured(provider: Provider) {
    return provider === "gmail" ? google.configured() : outlook.configured();
}

export function appOrigin(fallback?: string) {
    return (process.env.NEXT_PUBLIC_APP_URL || fallback || "http://localhost:3000").replace(/\/$/, "");
}

async function rows(userId: string, provider?: Provider): Promise<Row[]> {
    try {
        return provider
            ? await prisma.$queryRaw<Row[]>`
                SELECT id, provider, email, "refreshToken", "lastSyncAt", "lastError", "inboxSyncAt", "inboxError"
                FROM "MailAccount" WHERE "userId" = ${userId} AND provider = ${provider} ORDER BY id`
            : await prisma.$queryRaw<Row[]>`
                SELECT id, provider, email, "refreshToken", "lastSyncAt", "lastError", "inboxSyncAt", "inboxError"
                FROM "MailAccount" WHERE "userId" = ${userId} ORDER BY id`;
    } catch (error) {
        console.error("[mail] reading accounts failed (migration applied?):", error instanceof Error ? error.message : error);
        return [];
    }
}

/** The user's mailboxes, without their tokens. */
export async function listAccounts(userId: string, provider?: Provider): Promise<MailAccount[]> {
    return (await rows(userId, provider)).map((r) => ({
        id: r.id,
        provider: r.provider,
        email: r.email,
        lastSyncAt: r.lastSyncAt,
        lastError: r.lastError,
        inboxSyncAt: r.inboxSyncAt,
        inboxError: r.inboxError,
    }));
}

export async function saveAccount(userId: string, provider: Provider, email: string, refreshToken: string) {
    const sealed = seal(refreshToken, PURPOSE[provider]);
    await prisma.$executeRaw`
        INSERT INTO "MailAccount" ("userId", provider, email, "refreshToken", "updatedAt")
        VALUES (${userId}, ${provider}, ${email.toLowerCase()}, ${sealed}, now())
        ON CONFLICT ("userId", provider, email) DO UPDATE
            SET "refreshToken" = EXCLUDED."refreshToken", "lastError" = NULL, "inboxError" = NULL, "updatedAt" = now()
    `;
}

/** A fresh access token for this mailbox. Outlook rotates refresh tokens, so the new one is stored. */
export async function accessTokenFor(account: MailAccount & { refreshToken?: string }, userId: string): Promise<string> {
    const row = account.refreshToken ? (account as Row) : (await rows(userId)).find((r) => r.id === account.id);
    if (!row) throw new MailAccessError(`${PROVIDER_LABEL[account.provider]} isn't connected any more.`);
    const refreshToken = open(row.refreshToken, PURPOSE[row.provider]);

    if (row.provider === "gmail") return google.refresh(refreshToken);

    const fresh = await outlook.refresh(refreshToken);
    if (fresh.refreshToken && fresh.refreshToken !== refreshToken) {
        await prisma.$executeRaw`
            UPDATE "MailAccount" SET "refreshToken" = ${seal(fresh.refreshToken, PURPOSE.outlook)}, "updatedAt" = now()
            WHERE id = ${row.id}
        `.catch(() => undefined);
    }
    return fresh.accessToken;
}

export async function recordAlertSync(accountId: number, error: string | null) {
    await prisma.$executeRaw`
        UPDATE "MailAccount"
        SET "lastSyncAt" = CASE WHEN ${error}::text IS NULL THEN now() ELSE "lastSyncAt" END,
            "lastError" = ${error}, "updatedAt" = now()
        WHERE id = ${accountId}
    `.catch(() => undefined);
}

export async function recordInboxSync(accountId: number, error: string | null) {
    await prisma.$executeRaw`
        UPDATE "MailAccount"
        SET "inboxSyncAt" = CASE WHEN ${error}::text IS NULL THEN now() ELSE "inboxSyncAt" END,
            "inboxError" = ${error}, "updatedAt" = now()
        WHERE id = ${accountId}
    `.catch(() => undefined);
}

/** Disconnect one mailbox: revoke at the provider (best effort) and forget the token. */
export async function deleteAccount(userId: string, accountId: number) {
    const row = (await rows(userId)).find((r) => r.id === accountId);
    if (!row) return false;
    try {
        const token = open(row.refreshToken, PURPOSE[row.provider]);
        if (row.provider === "gmail") await google.revoke(token);
        // Microsoft has no token revoke endpoint for this flow; deleting the token is what counts.
    } catch {
        /* best effort */
    }
    await prisma.$executeRaw`DELETE FROM "MailAccount" WHERE id = ${accountId} AND "userId" = ${userId}`;
    return true;
}

/** Disconnect every mailbox of one provider (the radar's "Disconnect Gmail"). */
export async function deleteProvider(userId: string, provider: Provider) {
    for (const account of await listAccounts(userId, provider)) await deleteAccount(userId, account.id);
}
