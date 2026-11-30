/*
 * Pulls jobs out of job alert emails (StepStone, Indeed, LinkedIn, XING,
 * Glassdoor). Pure functions, no network.
 *
 * Links in these emails are NEVER followed by the server: they are personal
 * tracking links, and some of them do things when opened (StepStone's sign
 * you in via a one-time "magic link", Indeed's include "not interested").
 * Everything is read from the email itself, and the email's own link is
 * kept so opening a match in JobTrack behaves exactly like clicking it in
 * the email.
 *
 * Layouts seen in real alerts:
 *   StepStone  <a><strong>Title</strong></a> … location … company
 *   Indeed     <a>Title</a> <p>Company</p> <p>Postcode City</p>
 *   Glassdoor  <a> Company | Title | City | Salary </a>  (whole card is the link)
 *   LinkedIn   <a>Title</a> Company · City
 */

import { canonicalJobUrl } from "@/lib/job-url";
import { placeKind } from "@/lib/radar/filters";

export type AlertSite = "linkedin" | "stepstone" | "indeed" | "xing" | "glassdoor";

export type AlertJob = {
    site: AlertSite;
    /** A stable id for de-duplication (tracking links change per email). */
    key: string;
    url: string;
    title: string;
    company?: string;
    location?: string;
    salary?: string;
    context: string;
};

/**
 * Emails from the job sites that are about something else: your own
 * applications, interviews, messages, account notices. Their job links are
 * jobs you already know, not new offers.
 */
const NOT_AN_OFFER =
    /(\bbewerbung(en)?\b|\bbeworben\b|\bapplication\b|you applied|applied to|eingangsbestätigung|empfangsbestätigung|interview|vorstellungsgespräch|einladung|invitation|absage|rejected|nachricht von|new message|sent you a message|passwort|password|anmeld|sign[- ]in|login|konto|account|bestätig|verify|confirm|newsletter|webinar|rechnung|invoice|bewertung|review|gehaltsvergleich|salary report|profil.{0,20}(angesehen|aufgerufen|besucht)|viewed your profile|vernetz|connection|einstellungen|settings)/i;

/** True for alert / recommendation emails (new job offers), false for everything else. */
export function isJobOfferEmail(subject: string) {
    return !NOT_AN_OFFER.test(subject);
}

export const ALERT_SENDERS = [
    "stepstone.de",
    "linkedin.com",
    "indeed.com",
    "indeed.de",
    "xing.com",
    "glassdoor.com",
    "glassdoor.de",
];

const ENTITIES: Record<string, string> = {
    amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'",
    middot: "·", bull: "•", ndash: "–", mdash: "—", euro: "€", emsp: " ", ensp: " ", thinsp: " ", hairsp: " ",
    auml: "ä", ouml: "ö", uuml: "ü", Auml: "Ä", Ouml: "Ö", Uuml: "Ü", szlig: "ß",
};

export function decodeEntities(text: string) {
    return text
        .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
        .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
        .replace(/&([a-z]+|#39);/gi, (m, name) => ENTITIES[name] ?? ENTITIES[name.toLowerCase()] ?? m)
        .replace(/[\u200b-\u200f\u2028\u2029\ufeff]/g, "");
}

function textLines(html: string) {
    return decodeEntities(
        html
            .replace(/<[^>]*$/, "")
            .replace(/<!--[\s\S]*?-->/g, "")
            .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, " ")
            .replace(/<br\s*\/?>|<\/(p|div|tr|td|li|h\d|table|strong|b)>/gi, "\n")
            .replace(/<[^>]+>/g, " "),
    )
        .split("\n")
        .map((line) => line.replace(/\s+/g, " ").trim())
        .filter(Boolean);
}

export function siteOf(url: string): AlertSite | null {
    let host = "";
    try {
        host = new URL(url).hostname.toLowerCase();
    } catch {
        return null;
    }
    if (host.endsWith("linkedin.com")) return "linkedin";
    if (/(^|\.)stepstone\.[a-z]+$/.test(host)) return "stepstone";
    if (/(^|\.)indeed\.[a-z.]+$/.test(host)) return "indeed";
    if (host.endsWith("xing.com")) return "xing";
    if (/(^|\.)glassdoor\.[a-z.]+$/.test(host)) return "glassdoor";
    return null;
}

/** Link texts and lines that are buttons, navigation or footers, not jobs. */
const NOT_A_JOB =
    /(hilfebereich|hilfe-center|help ?cent(er|re)|kundenservice|interess|\bmelden\b|karriereseite|angeschaut|weil du|beworben hast|gepostet in|\bcommunity\b|read more|\bmembers\b|plane deine|vorstellungsgespr|anstellungsart|arbeitszeit|schnell bewerben|fähigkeiten|erhöhe deine chancen|weitere|verfeinern|abbestell|abmeld|unsubscribe|pausieren|datenschutz|\bprivacy\b|nutzungsbedingungen|\bterms\b|\bimpressum\b|\bkontakt\b|\bcontact\b|\bhilfe\b|\bhelp\b|\beinstellungen\b|\bsettings\b|\bverwalten\b|\bmanage\b|profil bearbeiten|edit profile|alle\s*jobs|all jobs|weitere jobs|more jobs|mehr anzeigen|show more|mehr erfahren|learn more|job anzeigen|view job|see job|jetzt bewerben|\bapply\b|passt nicht|not interested|\bfeedback\b|app herunterladen|\bdownload\b|^ja$|^nein$|^yes$|^no$|^(indeed|glassdoor|stepstone|linkedin|xing)$|@|^neu$|^new$|^promoted$|^gesponsert$|^sponsored$)/i;

const RATING = /^\d[.,]\d\s*★?$|★/;
// "Homeoffice möglich, Vollzeit", "Teilzeit", "Remote": job conditions, not a company or place.
const WORK_MODE = /^(homeoffice( möglich)?|home office|remote|hybrid|vollzeit|teilzeit|full[- ]time|part[- ]time|befristet|unbefristet|festanstellung|minijob|werkstudent)(\s*[,/·]\s*(homeoffice( möglich)?|home office|remote|hybrid|vollzeit|teilzeit|full[- ]time|part[- ]time|befristet|unbefristet|festanstellung))*$/i;
// "Homeoffice möglich, Teilzeit, Vo…" (cut off by the email) counts too.
const WORK_MODE_START = /^(homeoffice|home office|remote|hybrid|vollzeit|teilzeit|full[- ]time|part[- ]time)\b/i;
const COMPANY_SIZE = /\b\d[\d.,]*\s*[-–]\s*\d[\d.,]*\W*\s*(mitarbeiter|employees)\b|^\d[\d.,+]*\W*\s*(mitarbeiter|employees)$/i;
// Organisations whose name contains a city ("Ärztekammer Berlin", "Stadt Köln", "TU München").
const ORGANISATION = /(kammer|verband|universit|hochschule|\btu\b|klinik|krankenhaus|^stadt\s|\sstadt\s|landkreis|\bamt\b|ministerium|institut|gruppe|group|bank|sparkasse|versicherung|stiftung|werke|\bholding\b)/i;
const LEGAL_FORM = /\b(gmbh|ag|se|kg|kgaa|ug|e\.?\s?v\.?|inc|ltd|llc|gbr|ohg|co\.?)\b/i;
const JOB_WORDS =
    /(entwickler|developer|engineer|ingenieur|manager|werkstudent|praktik|intern|student|trainee|admin|analyst|designer|architect|consultant|berater|speziali|specialist|scientist|techniker|informatiker|support|lead|\((m|w|d|f|x)\/(m|w|d|f|x)\/(m|w|d|f|x)\)|all genders)/i;
const SALARY = /(€|\$|£|eur\b|gehalt|salary|arbeitgeber-sch)/i;
const AGE = /^(vor \d+|\d+\s*(tage?n?|days?|stunden|hours?|std\.?)\b.*|heute|today|gestern|yesterday|just now|gerade eben|.*\bago)$/i;

function usefulLines(lines: string[]) {
    return lines.filter(
        (line) =>
            /[a-zäöüß]{2}/i.test(line) && !line.startsWith("&") && !NOT_A_JOB.test(line) && !AGE.test(line) && !RATING.test(line),
    );
}

/** Community, salary and review sections (Glassdoor) link to the same site but aren't jobs. */
const NOT_A_JOB_LINK = /(community|\/posts?\/|\/bowl|\/reviews?\/|\/salar|\/interview|\/benefits|\/photos|\/blog|\/help|\/profile|\/settings|unsubscribe|abmelden)/i;

/** HTML after a link, cut where the next link starts (that's the next job or a button). */
function untilNextLink(html: string, from: number) {
    const rest = html.slice(from, from + 2500);
    const next = rest.search(/<a\b/i);
    return next === -1 ? rest : rest.slice(0, next);
}

function normalizeKey(value: string, max = 200) {
    return value.toLowerCase().replace(/\.{3}|…/g, "").replace(/\(.*?\)/g, "").replace(/[^a-z0-9äöüß]+/g, " ").trim().slice(0, max);
}

function looksLikeTitle(text: string) {
    return text.length >= 6 && text.length <= 160 && /[a-zäöü]{3}/i.test(text) && !NOT_A_JOB.test(text);
}

/** Buttons that do something on the site when opened ("I'm interested", "not a fit"…). */
const ACTION_LINK = /(interess|melden|passt nicht|not interested|^ja$|^nein$|^yes$|^no$|abbestell|unsubscribe|pausieren)/i;
const VIEW_LINK = /(job anzeigen|job ansehen|stelle ansehen|zum job|zur stelle|view job|see job|details)/i;

/**
 * Emails about a single job (StepStone "unsere Empfehlung: …", Indeed
 * "<Title> bei <Company>") sometimes have no title link: take the job from
 * the subject and the email's "view job" button.
 */
export function jobFromSubject(subject: string, html: string): AlertJob | null {
    let title: string | undefined;
    let company: string | undefined;
    let location: string | undefined;

    const recommendation = subject.match(/empfehlung:\s*(.+?)(?:\s+[–-]\s+(.+))?$/i);
    const indeedStyle = subject.match(/^(.+?)\s+bei\s+(.+?)(?::.*)?$/i);
    if (recommendation) [, title, location] = recommendation;
    else if (indeedStyle) [, title, company] = indeedStyle;
    if (!title || !looksLikeTitle(title)) return null;

    let link: { href: string; site: AlertSite } | null = null;
    for (const match of html.matchAll(/<a\b[^>]*?href\s*=\s*(["'])(.*?)\1[^>]*>([\s\S]*?)<\/a>/gi)) {
        const href = decodeEntities(match[2]).trim();
        const site = siteOf(href);
        const text = textLines(match[3]).join(" ");
        if (!site || NOT_A_JOB_LINK.test(href) || ACTION_LINK.test(text)) continue;
        if (VIEW_LINK.test(text)) {
            link = { href, site };
            break;
        }
        link ??= { href, site };
    }
    if (!link) return null;

    return {
        site: link.site,
        key: `${link.site}:${normalizeKey(title, 32)}|${normalizeKey(company ?? "")}`,
        url: link.href,
        title: title.trim(),
        company: company?.trim(),
        location: location?.trim(),
        context: subject,
    };
}

/** Finds the jobs in one alert email's HTML. */
export function parseAlertHtml(html: string): AlertJob[] {
    const found = new Map<string, AlertJob>();
    const anchors = /<a\b[^>]*?href\s*=\s*(["'])(.*?)\1[^>]*>([\s\S]*?)<\/a>/gi;

    for (const match of html.matchAll(anchors)) {
        const href = decodeEntities(match[2]).trim();
        const site = siteOf(href);
        if (!site) continue;

        // LinkedIn links are plain job pages; only those count there.
        if (site === "linkedin" && !/\/jobs\/view\//.test(href)) continue;
        if (NOT_A_JOB_LINK.test(href)) continue;

        const inside = usefulLines(textLines(match[3]));
        if (inside.length === 0) continue;

        const end = (match.index ?? 0) + match[0].length;
        const after = usefulLines(textLines(untilNextLink(html, end))).slice(0, 6);

        // Title: the link text, or for whole-card links (Glassdoor) the line that reads like a job title.
        const title0 = inside.length >= 2 ? (inside.find((line) => JOB_WORDS.test(line)) ?? inside[1] ?? inside[0]) : inside[0];
        if (!title0 || !looksLikeTitle(title0)) continue;
        let title = title0;

        // Everything else is sorted by what it is, not where it is: layouts differ per site and email.
        let company: string | undefined;
        let location: string | undefined;
        let salary: string | undefined;
        let remote = false;
        for (const line of [...inside.filter((l) => l !== title), ...after.filter((l) => l !== title)]) {
            if (line.length > 120) continue;
            if (SALARY.test(line)) {
                salary ??= line.replace(/\s*\(.*\)\s*$/, "");
            } else if (COMPANY_SIZE.test(line)) {
                continue;
            } else if (WORK_MODE.test(line) || (WORK_MODE_START.test(line) && line.length < 60 && !LEGAL_FORM.test(line))) {
                if (/remote|home ?office/i.test(line)) remote = true;
            } else if ((placeKind(line) === "de" && !LEGAL_FORM.test(line) && !ORGANISATION.test(line)) || /^remote$/i.test(line)) {
                location ??= line;
            } else if (!company) {
                company = line;
            } else if (LEGAL_FORM.test(line) && !LEGAL_FORM.test(company)) {
                // "Dingden" then "validdata GmbH": the first was a small town we don't know.
                location ??= company;
                company = line;
            }
        }
        if (!location && remote) location = "Remote";

        title = title.replace(/\s+/g, " ").trim();
        // Emails shorten long titles differently ("… f..."), so the key uses the start only.
        const key = `${site}:${normalizeKey(title, 32)}|${normalizeKey(company ?? "")}`;
        if (found.has(key)) continue;

        found.set(key, {
            site,
            key: key.slice(0, 300),
            url: (site === "linkedin" && canonicalJobUrl(href)) || href,
            title,
            company: company?.slice(0, 120),
            location: location?.slice(0, 120),
            salary: salary?.slice(0, 60),
            context: [...inside, ...after].join("\n").slice(0, 600),
        });
    }

    return [...found.values()].slice(0, 60);
}
