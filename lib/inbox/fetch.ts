import { htmlToText } from "@/lib/job-import";
import { gmailGet } from "@/lib/mail/google";
import { graphGet } from "@/lib/mail/outlook";

import type { InboxEmail } from "./types";

/*
 * Recent emails that might be a company's reply, from one mailbox. Read-only;
 * sent mail, drafts and promotions are left out. Only the text needed for the
 * status rules is kept, in memory.
 */

const MAX_MESSAGES = 80;

// Job alert / recommendation senders: never a reply about your application, and
// numerous enough to crowd real replies out. (StepStone's application
// confirmations come from other addresses and still get through.)
const ALERT_ONLY = [
    "jobagent.stepstone.de", "match.indeed.com", "alert.indeed.com", "jobalerts-noreply@linkedin.com",
    "jobs-listings@linkedin.com", "jobs-noreply@linkedin.com", "noreply@glassdoor.com", "jobs@xing.com", "jobalert@xing.com",
];
const isAlertSender = (address: string) => ALERT_ONLY.some((a) => (a.includes("@") ? address === a : address.endsWith(`@${a}`) || address.endsWith(`.${a}`)));
const CONCURRENCY = 5;

// Words a reply about an application almost always contains (subject or text).
const SEARCH_WORDS = [
    "Bewerbung", "Bewerbungen", "beworben", "Vorstellungsgespräch", "Kennenlernen", "Absage", "Vertragsangebot",
    "application", "applying", "interview", "candidacy", '"job offer"', '"offer letter"',
];
const LOOKS_RELEVANT = /bewerb|vorstellungsgespr|kennenlern|gespräch|absage|vertragsangebot|application|applying|interview|candidac|offer|einladung|invitation/i;

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
    const results: R[] = [];
    let index = 0;
    await Promise.all(
        Array.from({ length: Math.min(limit, items.length) }, async () => {
            while (index < items.length) results.push(await fn(items[index++]));
        }),
    );
    return results;
}

/** Drop quoted earlier messages ("Am … schrieb …", "On … wrote:", "> …") and long footers. */
export function ownText(text: string) {
    const lines = text.replace(/\r/g, "").split("\n");
    const out: string[] = [];
    for (const line of lines) {
        if (/^\s*>/.test(line)) continue;
        if (/^\s*(?:am|on) .{6,90}(?:schrieb|wrote)\s*.*:?\s*$/i.test(line)) break;
        if (/^\s*-{2,}\s*(?:original(?:nachricht| message)|ursprüngliche nachricht)/i.test(line)) break;
        // Job sites append recommendations ("Du passt auch gut zu diesen Jobs") with other companies' names.
        if (/^\s*(?:erhöhe deine chancen|du passt auch gut|ähnliche jobs|weitere (?:passende )?jobs|diese jobs könnten|similar jobs|jobs you (?:may|might)|recommended (?:for you|jobs)|empfohlene jobs|people also (?:applied|viewed))/i.test(line)) break;
        if (/^\s*(?:von|from):\s.+$/i.test(line) && out.length > 3) break;
        out.push(line);
    }
    return out.join("\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, 10_000);
}

/*
 * Forwarded emails ("Fwd:", "WG:", "TR:", or an Outlook rule that forwards to
 * Gmail) carry the company's message below a header block:
 *
 *   ---------- Forwarded message ---------      ________________________________
 *   From: Recruiting <jobs@acme.de>             Von: Recruiting <jobs@acme.de>
 *   Date: …                                     Gesendet: …
 *   Subject: Ihre Bewerbung                     An: …
 *                                               Betreff: Ihre Bewerbung
 *
 * The status rules should see that original sender, subject and text.
 */
const FWD_FROM = /^\s*\*?(?:from|von|de|da)\s*\*?\s*:\s*(.+?)\s*$/i;
const FWD_SUBJECT = /^\s*\*?(?:subject|betreff|objet|oggetto|asunto)\s*\*?\s*:\s*(.*?)\s*$/i;
const FWD_HEADER = /^\s*\*?(?:from|von|de|da|to|an|à|a|cc|bcc|date|datum|sent|gesendet|envoyé|inviato|enviado|subject|betreff|objet|oggetto|asunto|reply-to|antwort an)\s*\*?\s*:/i;
const FWD_MARKER = /forwarded message|weitergeleitete nachricht|original message|ursprüngliche nachricht|message transféré|message d'origine|messaggio inoltrato|mensaje reenviado|^\s*_{8,}\s*$|^\s*-{5,}/i;
const FWD_SUBJECT_PREFIX = /^\s*(?:fwd?|wg|tr|fw|inoltro|rv|doorgestuurd)\s*:/i;

function parseSender(value: string) {
    const cleaned = value.replace(/\[mailto:([^\]]+)\]/i, "<$1>").replace(/\s+/g, " ").trim();
    const m = cleaned.match(/^"?([^"<]*?)"?\s*<([^>\s]+@[^>\s]+)>/);
    if (m) return { name: m[1].trim(), address: m[2].toLowerCase() };
    const bare = cleaned.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/);
    return { name: bare ? cleaned.replace(bare[0], "").replace(/[<>()"]/g, "").trim() : cleaned, address: bare ? bare[0].toLowerCase() : "" };
}

/** The original message inside a forwarded email, or null when it isn't one. */
export function unwrapForwarded(subject: string, text: string) {
    const lines = text.replace(/\r/g, "").split("\n");
    const limit = Math.min(lines.length, 60);
    for (let i = 0; i < limit; i++) {
        const from = lines[i].match(FWD_FROM);
        if (!from) continue;
        // A header block: "From:" with a "Subject:" a few lines below it.
        let subjectLine = -1;
        for (let j = i + 1; j < Math.min(i + 8, lines.length); j++) {
            if (FWD_SUBJECT.test(lines[j])) {
                subjectLine = j;
                break;
            }
            if (!FWD_HEADER.test(lines[j]) && lines[j].trim()) break;
        }
        if (subjectLine === -1) continue;
        const marked = FWD_SUBJECT_PREFIX.test(subject) || lines.slice(Math.max(0, i - 3), i).some((l) => FWD_MARKER.test(l));
        if (!marked) continue;

        let end = subjectLine + 1;
        while (end < lines.length && FWD_HEADER.test(lines[end])) end++;
        const sender = parseSender(from[1]);
        if (!sender.address) continue;
        return {
            fromName: sender.name,
            fromAddress: sender.address,
            subject: lines[subjectLine].match(FWD_SUBJECT)![1] || subject.replace(FWD_SUBJECT_PREFIX, "").trim(),
            text: lines.slice(end).join("\n"),
        };
    }
    return null;
}

/** The email as the status rules should see it: forwarded emails are unwrapped first. */
function asReceived(fromName: string, fromAddress: string, subject: string, text: string) {
    const original = unwrapForwarded(subject, text);
    if (original) return { ...original, text: ownText(original.text) };
    return { fromName, fromAddress, subject, text: ownText(text) };
}

function parseFrom(value: string) {
    const m = value.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
    return m ? { name: m[1].trim(), address: m[2].trim().toLowerCase() } : { name: "", address: value.trim().toLowerCase() };
}

const messageKey = (id: string | undefined | null, fallback: string) =>
    id ? `mid:${id.trim().replace(/^<|>$/g, "").toLowerCase()}` : fallback;

/* --------------------------------- Gmail --------------------------------- */

type Part = { mimeType?: string; body?: { data?: string }; parts?: Part[] };
type GmailMessage = { id: string; internalDate?: string; payload?: Part & { headers?: Array<{ name: string; value: string }> } };

const decode = (data: string) => Buffer.from(data.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");

function partText(part: Part | undefined, type: string): string {
    if (!part) return "";
    if (part.mimeType === type && part.body?.data) return decode(part.body.data);
    for (const child of part.parts ?? []) {
        const found = partText(child, type);
        if (found) return found;
    }
    return "";
}

export async function gmailEmails(accessToken: string, accountEmail: string, since: Date): Promise<InboxEmail[]> {
    const after = `${since.getUTCFullYear()}/${since.getUTCMonth() + 1}/${since.getUTCDate()}`;
    const query = `after:${after} -in:sent -in:drafts -in:chats -category:promotions -from:me -from:(${ALERT_ONLY.join(" OR ")}) (${SEARCH_WORDS.join(" OR ")})`;
    const list = await gmailGet<{ messages?: Array<{ id: string }> }>(
        accessToken,
        `messages?maxResults=${MAX_MESSAGES}&q=${encodeURIComponent(query)}`,
    );

    const messages = await mapLimit(list.messages ?? [], CONCURRENCY, (m) =>
        gmailGet<GmailMessage>(accessToken, `messages/${m.id}?format=full`).catch(() => null),
    );

    return messages
        .filter((m): m is GmailMessage => Boolean(m?.payload))
        .map((m) => {
            const header = (name: string) => m.payload?.headers?.find((h) => h.name.toLowerCase() === name)?.value ?? "";
            const from = parseFrom(header("from"));
            const plain = partText(m.payload, "text/plain");
            const text = plain || htmlToText(partText(m.payload, "text/html"));
            return {
                key: messageKey(header("message-id"), `gmail:${m.id}`),
                accountEmail,
                ...asReceived(from.name, from.address, header("subject"), text),
                receivedAt: m.internalDate ? new Date(Number(m.internalDate)) : new Date(),
            };
        })
        .filter((e) => e.fromAddress !== accountEmail.toLowerCase());
}

/* -------------------------------- Outlook -------------------------------- */

type GraphMessage = {
    id: string;
    internetMessageId?: string;
    subject?: string;
    bodyPreview?: string;
    receivedDateTime?: string;
    from?: { emailAddress?: { name?: string; address?: string } };
    body?: { contentType?: string; content?: string };
};
type GraphPage = { value?: GraphMessage[]; "@odata.nextLink"?: string };

export async function outlookEmails(accessToken: string, accountEmail: string, since: Date): Promise<InboxEmail[]> {
    const candidates: GraphMessage[] = [];
    // Inbox and junk (rejections sometimes land there). Newest first, up to 150 per folder.
    for (const folder of ["inbox", "junkemail"]) {
        let next: string | undefined =
            `/mailFolders/${folder}/messages?$filter=${encodeURIComponent(`receivedDateTime ge ${since.toISOString()}`)}` +
            `&$orderby=receivedDateTime desc&$top=50&$select=id,internetMessageId,subject,bodyPreview,receivedDateTime,from`;
        for (let page = 0; next && page < 3; page++) {
            const data: GraphPage = await graphGet<GraphPage>(accessToken, next);
            candidates.push(
                ...(data.value ?? []).filter(
                    (m) => !isAlertSender((m.from?.emailAddress?.address ?? "").toLowerCase()) && LOOKS_RELEVANT.test(`${m.subject ?? ""} ${m.bodyPreview ?? ""}`),
                ),
            );
            next = data["@odata.nextLink"];
        }
    }

    const full = await mapLimit(candidates.slice(0, MAX_MESSAGES), CONCURRENCY, (m) =>
        graphGet<GraphMessage>(accessToken, `/messages/${m.id}?$select=id,internetMessageId,subject,receivedDateTime,from,body`, true).catch(() => null),
    );

    return full
        .filter((m): m is GraphMessage => Boolean(m))
        .map((m) => {
            const content = m.body?.content ?? "";
            const text = m.body?.contentType === "html" ? htmlToText(content) : content;
            return {
                key: messageKey(m.internetMessageId, `outlook:${m.id}`),
                accountEmail,
                ...asReceived(m.from?.emailAddress?.name ?? "", (m.from?.emailAddress?.address ?? "").toLowerCase(), m.subject ?? "", text),
                receivedAt: m.receivedDateTime ? new Date(m.receivedDateTime) : new Date(),
            };
        })
        .filter((e) => e.fromAddress !== accountEmail.toLowerCase());
}
