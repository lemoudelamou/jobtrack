import { prisma } from "@/lib/prisma";
import { accessTokenFor, listAccounts, recordInboxSync, type MailAccount } from "@/lib/mail/accounts";
import { MailAccessError } from "@/lib/mail/errors";

import { classify } from "./classify";
import { interviewHint } from "./dates";
import { gmailEmails, outlookEmails } from "./fetch";
import { guessCompany, guessPosition } from "./guess";
import { matchJob, type JobLite, type Match } from "./match";
import type { InboxEmail, InterviewHint, StatusKind } from "./types";

/*
 * Check every connected mailbox for replies from companies and store a
 * suggestion for each one that would change an application. Nothing on the
 * board changes here: the user confirms each suggestion.
 */

const FIRST_LOOK_DAYS = 45;
const OVERLAP_DAYS = 3;
const AUTO_EVERY_MS = 30 * 60_000;

const STAGE: Record<string, number> = { Wishlist: 0, Applied: 1, Interview: 2, Offer: 3, Rejected: 4 };

/** Would this email move the application on? (Old news never moves it back.) */
function worthSuggesting(kind: StatusKind, job: JobLite, hint: InterviewHint | null) {
    const stage = STAGE[job.status] ?? 0;
    switch (kind) {
        case "applied":
            return stage === 0;
        case "interview":
            return stage <= 1 || (job.status === "Interview" && !job.interviewDate && Boolean(hint?.date));
        case "rejected":
            return job.status !== "Rejected";
        case "offer":
            return job.status !== "Offer";
    }
}

async function emailsFrom(account: MailAccount, userId: string): Promise<InboxEmail[]> {
    const since = account.inboxSyncAt
        ? new Date(new Date(account.inboxSyncAt).getTime() - OVERLAP_DAYS * 86_400_000)
        : new Date(Date.now() - FIRST_LOOK_DAYS * 86_400_000);
    try {
        const token = await accessTokenFor(account, userId);
        const emails = account.provider === "gmail"
            ? await gmailEmails(token, account.email, since)
            : await outlookEmails(token, account.email, since);
        await recordInboxSync(account.id, null);
        return emails;
    } catch (error) {
        await recordInboxSync(account.id, error instanceof MailAccessError ? error.message : `Couldn't read ${account.email}.`);
        throw error;
    }
}

export type SyncResult = {
    checked: number;
    found: number;
    errors: Array<{ email: string; message: string }>;
    skipped?: boolean;
};

export async function syncInbox(userId: string, { auto = false } = {}): Promise<SyncResult> {
    const accounts = await listAccounts(userId);
    if (!accounts.length) return { checked: 0, found: 0, errors: [] };

    // The dashboard checks on its own at most every 30 minutes.
    if (auto && accounts.every((a) => a.inboxSyncAt && Date.now() - new Date(a.inboxSyncAt).getTime() < AUTO_EVERY_MS)) {
        return { checked: 0, found: 0, errors: [], skipped: true };
    }

    const results = await Promise.allSettled(accounts.map((a) => emailsFrom(a, userId)));
    const errors = results.flatMap((r, i) =>
        r.status === "rejected"
            ? [{ email: accounts[i].email, message: r.reason instanceof MailAccessError ? r.reason.message : "Couldn't read this mailbox." }]
            : [],
    );

    // The same email in two inboxes is one email.
    const byKey = new Map<string, InboxEmail>();
    for (const r of results) if (r.status === "fulfilled") for (const e of r.value) if (!byKey.has(e.key)) byKey.set(e.key, e);
    const emails = [...byKey.values()];
    if (!emails.length) return { checked: 0, found: 0, errors };

    const { found } = await suggestFromEmails(userId, emails);
    return { checked: emails.length, found, errors };
}

/**
 * Classify emails, match them to the user's jobs and store a suggestion for
 * each application they would change (the latest news per application).
 * Used by the mailbox check.
 */
export async function suggestFromEmails(userId: string, emails: InboxEmail[]) {
    const known = new Set(
        (
            await prisma.$queryRaw<Array<{ messageKey: string }>>`
                SELECT "messageKey" FROM "StatusSuggestion" WHERE "userId" = ${userId} AND "messageKey" = ANY(${emails.map((e) => e.key)})
            `
        ).map((r) => r.messageKey),
    );

    const jobs: JobLite[] = await prisma.job.findMany({
        where: { userId },
        select: { id: true, company: true, position: true, status: true, interviewDate: true },
    });

    // Classify, then keep only the latest news per application: a confirmation
    // followed by a rejection becomes one "Rejected" suggestion.
    type Item = { email: InboxEmail; kind: StatusKind; evidence: string; match: Match | null; company: string; position: string };
    let recognised = 0;
    const groups = new Map<string, Item[]>();
    for (const email of emails.sort((a, b) => a.receivedAt.getTime() - b.receivedAt.getTime())) {
        if (known.has(email.key)) continue;
        const result = classify(email.subject, email.text);
        if (!result) continue;
        recognised++;
        const named = guessCompany(email);
        const match = matchJob(email, jobs, { titleOnly: !named });
        const company = match ? "" : named;
        const position = match ? "" : guessPosition(email);
        const flat = (t: string) => t.toLowerCase().replace(/\([^)]*\)/g, "").replace(/[^a-z0-9]/g, "");
        // Different jobs at the same company stay apart; replies that don't name the job join it later.
        const target =
            match && !match.ambiguous
                ? `job:${match.job.id}`
                : company
                  ? `co:${flat(company)}${position ? `|${flat(position)}` : ""}`
                  : `msg:${email.key}`;
        const item: Item = { email, kind: result.kind, evidence: result.evidence, match, company, position };
        groups.set(target, [...(groups.get(target) ?? []), item]);
    }

    // A reply naming only the company ("Deine Bewerbung bei zeb") belongs to that company's
    // one application, when there's exactly one.
    for (const [key, items] of [...groups.entries()]) {
        if (!key.startsWith("co:") || key.includes("|")) continue;
        const siblings = [...groups.keys()].filter((k) => k.startsWith(`${key}|`));
        if (siblings.length !== 1) continue;
        const merged = [...groups.get(siblings[0])!, ...items].sort((a, b) => a.email.receivedAt.getTime() - b.email.receivedAt.getTime());
        groups.set(siblings[0], merged);
        groups.delete(key);
    }

    let found = 0;
    for (const items of groups.values()) {
        const latest = items[items.length - 1];
        const earlier = items.slice(0, -1);
        const appliedAt = items[0].email.receivedAt;
        // Fill in a title/company the latest email doesn't name from earlier ones.
        const company = latest.company || earlier.map((i) => i.company).find(Boolean) || "";
        const position = latest.position || [...earlier].reverse().map((i) => i.position).find(Boolean) || "";

        const { email, kind, evidence, match } = latest;
        const hint: InterviewHint | null = kind === "interview" ? interviewHint(email.subject, email.text, email.receivedAt) : null;
        const worth = !match || match.ambiguous || worthSuggesting(kind, match.job, hint);

        // Earlier emails of the group are remembered as handled, so they never come back on their own.
        for (const old of worth ? earlier : items) {
            await prisma.$executeRaw`
                INSERT INTO "StatusSuggestion" ("userId", "jobId", "messageKey", kind, "accountEmail", "fromName", "fromAddress",
                    subject, snippet, "receivedAt", state, "updatedAt")
                VALUES (${userId}, ${old.match?.job.id ?? null}, ${old.email.key}, ${old.kind}, ${old.email.accountEmail}, '', '',
                    '', '', ${old.email.receivedAt}, 'superseded', now())
                ON CONFLICT ("userId", "messageKey") DO NOTHING
            `;
        }
        if (!worth) continue;

        const inserted = await prisma.$executeRaw`
            INSERT INTO "StatusSuggestion"
                ("userId", "jobId", "messageKey", kind, "accountEmail", "fromName", "fromAddress", subject, snippet,
                 "receivedAt", "interviewAt", "interviewTime", "interviewType", "matchScore",
                 "companyGuess", "positionGuess", "appliedAt", "updatedAt")
            VALUES (${userId}, ${match?.job.id ?? null}, ${email.key}, ${kind}, ${email.accountEmail},
                    ${email.fromName.slice(0, 200)}, ${email.fromAddress.slice(0, 200)}, ${email.subject.slice(0, 300)},
                    ${evidence.slice(0, 300)}, ${email.receivedAt}, ${hint?.date ?? null}, ${hint?.time ?? null},
                    ${hint?.type ?? null}, ${match ? (match.ambiguous ? -match.score : match.score) : 0},
                    ${company.slice(0, 120)}, ${position.slice(0, 150)}, ${appliedAt}, now())
            ON CONFLICT ("userId", "messageKey") DO NOTHING
        `;
        if (!inserted) continue;
        found += inserted;

        // Older pending news about the same application is replaced by this one.
        if (match && !match.ambiguous) {
            await prisma.$executeRaw`
                UPDATE "StatusSuggestion" SET state = 'superseded', snippet = '', "updatedAt" = now()
                WHERE "userId" = ${userId} AND state = 'pending' AND "jobId" = ${match.job.id} AND "receivedAt" < ${email.receivedAt}
            `;
        } else if (company) {
            await prisma.$executeRaw`
                UPDATE "StatusSuggestion" SET state = 'superseded', snippet = '', "updatedAt" = now()
                WHERE "userId" = ${userId} AND state = 'pending' AND "jobId" IS NULL AND lower("companyGuess") = ${company.toLowerCase()}
                  AND "receivedAt" < ${email.receivedAt}
            `;
        }
    }

    return { found, recognised };
}
