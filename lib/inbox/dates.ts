import type { InterviewHint } from "./types";

/*
 * The interview date, time and kind from an invitation, when the email
 * states exactly one date. Several dates (a list of slots to choose from)
 * give no date: the user picks one when confirming.
 */

const MONTHS: Record<string, number> = {
    jan: 0, januar: 0, january: 0, feb: 1, februar: 1, february: 1, mär: 2, märz: 2, maerz: 2, mar: 2, march: 2,
    apr: 3, april: 3, mai: 4, may: 4, jun: 5, juni: 5, june: 5, jul: 6, juli: 6, july: 6, aug: 7, august: 7,
    sep: 8, sept: 8, september: 8, okt: 9, oktober: 9, oct: 9, october: 9, nov: 10, november: 10, dez: 11, dezember: 11, dec: 11, december: 11,
};
const MONTH_RE = Object.keys(MONTHS).sort((a, b) => b.length - a.length).join("|");

type Found = { date: Date; at: number; end: number };

function makeDate(year: number | null, month: number, day: number, sent: Date): Date | null {
    if (month < 0 || month > 11 || day < 1 || day > 31) return null;
    let y = year ?? sent.getUTCFullYear();
    if (y < 100) y += 2000;
    let date = new Date(Date.UTC(y, month, day, 12));
    if (date.getUTCMonth() !== month) return null; // 31.02.
    // No year given and the date already passed when the email was sent: next year.
    if (year === null && date.getTime() < sent.getTime() - 86_400_000) date = new Date(Date.UTC(y + 1, month, day, 12));
    return date;
}

function dates(text: string, sent: Date): Found[] {
    const out: Found[] = [];
    // 24.10.2026, 24.10.26, 24.10.
    for (const m of text.matchAll(/(?<![\d.])(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})?(?![\d])/g)) {
        const d = makeDate(m[3] ? Number(m[3]) : null, Number(m[2]) - 1, Number(m[1]), sent);
        if (d) out.push({ date: d, at: m.index!, end: m.index! + m[0].length });
    }
    // 24. Oktober 2026, 24 October, 24th of October
    for (const m of text.matchAll(new RegExp(`(?<!\\d)(\\d{1,2})(?:\\.|st|nd|rd|th)?\\s*(?:of\\s+)?(${MONTH_RE})\\.?(?:\\s+(\\d{4}))?\\b`, "gi"))) {
        const d = makeDate(m[3] ? Number(m[3]) : null, MONTHS[m[2].toLowerCase()], Number(m[1]), sent);
        if (d) out.push({ date: d, at: m.index!, end: m.index! + m[0].length });
    }
    // October 24, 2026 / Oct 24
    for (const m of text.matchAll(new RegExp(`\\b(${MONTH_RE})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?\\b`, "gi"))) {
        const d = makeDate(m[3] ? Number(m[3]) : null, MONTHS[m[1].toLowerCase()], Number(m[2]), sent);
        if (d) out.push({ date: d, at: m.index!, end: m.index! + m[0].length });
    }
    // 2026-10-24
    for (const m of text.matchAll(/\b(20\d{2})-(\d{2})-(\d{2})\b/g)) {
        const d = makeDate(Number(m[1]), Number(m[2]) - 1, Number(m[3]), sent);
        if (d) out.push({ date: d, at: m.index!, end: m.index! + m[0].length });
    }
    return out;
}

function timeNear(text: string, from: number): string | null {
    const window = text.slice(from, from + 60);
    const h24 = window.match(/(?:um|at|ab|,|von|from|-|–)?\s*(\d{1,2})[:.](\d{2})\s*(?:uhr|h\b)?(?!\s*(?:am|pm))/i);
    const ampm = window.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)/i);
    const uhr = window.match(/\b(\d{1,2})\s*uhr\b/i);
    let hours: number | null = null;
    let minutes = 0;
    if (ampm && (!h24 || (ampm.index ?? 99) <= (h24.index ?? 99))) {
        hours = Number(ampm[1]) % 12 + (/p/i.test(ampm[3]) ? 12 : 0);
        minutes = Number(ampm[2] ?? 0);
    } else if (h24) {
        hours = Number(h24[1]);
        minutes = Number(h24[2]);
    } else if (uhr) {
        hours = Number(uhr[1]);
    }
    if (hours === null || hours > 23 || minutes > 59) return null;
    return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

function typeOf(text: string): InterviewHint["type"] {
    if (/\b(?:teams|zoom|google meet|meet\.google|webex|skype|video(?:call|-call|konferenz| call| interview)?|videogespräch|online-?(?:gespräch|interview|meeting)|virtuell\w*|virtual)\b/i.test(text)) return "Video";
    if (/\b(?:telefon\w*|phone (?:call|interview|screen)|anruf|call you|rufen (?:sie|dich) an)\b/i.test(text)) return "Phone";
    if (/\b(?:vor ort|in unserem büro|in unseren räumlichkeiten|in our office|on[- ]?site|persönlich(?:es)? (?:gespräch|kennenlernen) bei uns|unserer adresse)\b/i.test(text)) return "On-site";
    return null;
}

export function interviewHint(subject: string, text: string, sent: Date): InterviewHint {
    const all = `${subject}\n${text}`.slice(0, 8_000);
    const horizon = sent.getTime() + 120 * 86_400_000;
    // Dates from the day the email was sent up to 4 months later.
    const found = dates(all, sent).filter((f) => f.date.getTime() >= sent.getTime() - 86_400_000 && f.date.getTime() <= horizon);
    const distinct = [...new Set(found.map((f) => f.date.toISOString()))];
    const one = distinct.length === 1 ? found.find((f) => f.date.toISOString() === distinct[0])! : null;
    return {
        date: one?.date ?? null,
        time: one ? timeNear(all, one.end) : null,
        type: typeOf(all),
    };
}
