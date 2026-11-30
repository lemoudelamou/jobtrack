import { appOrigin, deleteProvider, listAccounts, providerConfigured, saveAccount } from "@/lib/mail/accounts";
import { MailAccessError } from "@/lib/mail/errors";
import { authUrl, exchangeCode, gmailGet, GMAIL_SCOPE } from "@/lib/mail/google";

/*
 * Gmail helpers used by the radar (job alert emails). The accounts
 * themselves live in lib/mail/accounts.ts, where a user can have several
 * Gmail accounts and Outlook too.
 */

export { appOrigin, authUrl, exchangeCode, gmailGet, GMAIL_SCOPE };
export { MailAccessError as GmailAccessError };

export function gmailConfigured() {
    return providerConfigured("gmail");
}

export type GmailStatus = { email: string; lastSyncAt: Date | null; lastError: string | null; count: number };

/** All of the user's Gmail accounts, summed up for the radar ("a@x.com, b@y.com"). */
export async function getGmailStatus(userId: string): Promise<GmailStatus | null> {
    const accounts = await listAccounts(userId, "gmail");
    if (!accounts.length) return null;
    const synced = accounts.map((a) => a.lastSyncAt).filter((d): d is Date => Boolean(d));
    return {
        email: accounts.map((a) => a.email).join(", "),
        lastSyncAt: synced.length ? new Date(Math.max(...synced.map((d) => new Date(d).getTime()))) : null,
        lastError: accounts.find((a) => a.lastError)?.lastError ?? null,
        count: accounts.length,
    };
}

export async function saveConnection(userId: string, email: string, refreshToken: string) {
    await saveAccount(userId, "gmail", email, refreshToken);
}

/** The radar's "Disconnect Gmail": every Gmail account. */
export async function disconnect(userId: string) {
    await deleteProvider(userId, "gmail");
}
