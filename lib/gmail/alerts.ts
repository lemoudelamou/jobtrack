import type { FeedJob } from "@/lib/radar/arbeitnow";
import { accessTokenFor, listAccounts, recordAlertSync, type MailAccount } from "@/lib/mail/accounts";
import { MailAccessError } from "@/lib/mail/errors";
import { gmailGet } from "@/lib/mail/google";
import { ALERT_SENDERS, isJobOfferEmail, jobFromSubject, parseAlertHtml, type AlertJob } from "./parse-alert";

/*
 * Job alert emails -> radar postings. Reads (never changes) recent alerts
 * from the job sites, extracts each job, and hands them to the radar to be
 * scored against the CV like any other source.
 */

const MAX_MESSAGES = 25;
const CONCURRENCY = 5;

type MessageList = { messages?: Array<{ id: string }> };
type Part = { mimeType?: string; body?: { data?: string }; parts?: Part[] };
type Message = { id: string; internalDate?: string; payload?: Part & { headers?: Array<{ name: string; value: string }> } };

function decodeBody(data: string) {
    return Buffer.from(data.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
}

function htmlOf(part: Part | undefined): string {
    if (!part) return "";
    if (part.mimeType === "text/html" && part.body?.data) return decodeBody(part.body.data);
    for (const child of part.parts ?? []) {
        const html = htmlOf(child);
        if (html) return html;
    }
    return "";
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
    const results: R[] = [];
    let index = 0;
    await Promise.all(
        Array.from({ length: Math.min(limit, items.length) }, async () => {
            while (index < items.length) {
                const item = items[index++];
                results.push(await fn(item));
            }
        }),
    );
    return results;
}

const SITE_LABEL: Record<AlertJob["site"], string> = {
    linkedin: "LinkedIn",
    stepstone: "StepStone",
    indeed: "Indeed",
    xing: "XING",
    glassdoor: "Glassdoor",
};

function toFeedJob(job: AlertJob, receivedAt: Date | undefined): FeedJob {
    return {
        source: `alert-${job.site}`,
        // Tracking links differ per email, so the id comes from site + title + company.
        externalId: job.key,
        title: job.title,
        company: job.company,
        location: job.location,
        remote: /\b(remote|home ?office)\b/i.test(`${job.title} ${job.location ?? ""}`),
        tags: [SITE_LABEL[job.site]],
        jobTypes: [],
        publishedAt: receivedAt,
        url: job.url,
        // Alerts carry no ad text; title, company, location and the snippet are what we can score.
        description: [job.title, job.company, job.location, job.context].filter(Boolean).join("\n"),
        salary: job.salary,
    };
}

/**
 * Jobs from the alert emails in all of this user's Gmail accounts, or null
 * when no Gmail is connected. `sinceDays` limits how far back to read.
 * One failing account doesn't stop the others; if all fail, the first error is thrown.
 */
export async function fetchAlertJobs(userId: string, sinceDays: number): Promise<FeedJob[] | null> {
    const accounts = await listAccounts(userId, "gmail");
    if (!accounts.length) return null;

    const results = await Promise.allSettled(accounts.map((account) => alertJobsFrom(account, userId, sinceDays)));
    const ok = results.filter((r): r is PromiseFulfilledResult<FeedJob[]> => r.status === "fulfilled");
    if (!ok.length) throw (results[0] as PromiseRejectedResult).reason;

    // The same alert can reach two inboxes.
    const seen = new Set<string>();
    return ok.flatMap((r) => r.value).filter((job) => !seen.has(job.externalId) && Boolean(seen.add(job.externalId)));
}

async function alertJobsFrom(account: MailAccount, userId: string, sinceDays: number): Promise<FeedJob[]> {
    try {
        const accessToken = await accessTokenFor(account, userId);
        const days = Math.max(1, Math.min(14, Math.ceil(sinceDays)));
        // Job sites' emails from the last days, minus application / account emails.
        const query = `from:(${ALERT_SENDERS.join(" OR ")}) -subject:(Bewerbung OR beworben OR application) newer_than:${days}d`;
        const list = await gmailGet<MessageList>(
            accessToken,
            `messages?maxResults=${MAX_MESSAGES}&q=${encodeURIComponent(query)}`,
        );

        const messages = await mapLimit(list.messages ?? [], CONCURRENCY, (m) =>
            gmailGet<Message>(accessToken, `messages/${m.id}?format=full`).catch(() => null),
        );

        const emails = messages
            .filter((m): m is Message => Boolean(m))
            // Only alert / recommendation emails: not confirmations of your own applications, messages, etc.
            .map((m) => ({
                subject: m.payload?.headers?.find((h) => h.name.toLowerCase() === "subject")?.value ?? "",
                html: htmlOf(m.payload),
                receivedAt: m.internalDate ? new Date(Number(m.internalDate)) : undefined,
            }))
            .filter((m) => isJobOfferEmail(m.subject))
            .filter((m) => m.html);

        const seen = new Set<string>();
        const jobs: FeedJob[] = [];
        for (const email of emails) {
            const found = parseAlertHtml(email.html);
            const single = found.length === 0 ? jobFromSubject(email.subject, email.html) : null;
            for (const job of single ? [single] : found) {
                if (seen.has(job.key)) continue;
                seen.add(job.key);
                jobs.push(toFeedJob(job, email.receivedAt));
            }
        }

        await recordAlertSync(account.id, null);
        return jobs;
    } catch (error) {
        await recordAlertSync(account.id, error instanceof MailAccessError ? error.message : "Reading job alert emails failed.");
        throw error;
    }
}
