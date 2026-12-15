import type { InboxEmail } from "./types";

/*
 * Company and job title read from a reply, for adding an application that
 * isn't on the board yet. Best effort; the user can edit both before adding.
 */

const SENDER_NOISE = /\b(?:recruiting|recruitment|talent acquisition|talent team|talent|karriere|careers?|jobs?|hr|human resources|personal(?:abteilung)?|bewerbermanagement|team|no-?reply|noreply|notifications?|via|from|von)\b/gi;
const NOT_A_COMPANY = /^(?:personio|join|softgarden|stepstone|linkedin|indeed|xing|glassdoor|greenhouse|lever|workday|smartrecruiters|sap successfactors|successfactors|onlyfy|recruitee|workable|bamboohr|teamtailor|ashby|d\.vinci|rexx|concludis|umantis|google|microsoft|outlook|gmail)$/i;
const LEGAL = String.raw`(?:GmbH & Co\. KG|GmbH|AG|SE|KG|KGaA|UG(?: \(haftungsbeschränkt\))?|e\.V\.|Inc\.?|Ltd\.?|LLC|S\.A\.|B\.V\.)`;

const tidy = (s: string) => s.replace(/\s+/g, " ").replace(/^[\s"'„“”–:-]+|[\s"'„“”–:,.!-]+$/g, "").trim();

function fromSubject(subject: string) {
    const m =
        subject.match(/\b(?:bei|an) (?:der |dem |den |die )?(?!(?:uns|dir|ihnen|euch|dich|sie)\b)([\wÄÖÜäöü0-9][^|–:!?\n]{1,60}?)(?:\s*(?:[|–:!?]| - )|$)/) ??
        subject.match(/\b(?:application (?:to|at|with)|applying (?:to|at)|at) ([A-Z0-9][^|–:!?\n]{1,60}?)(?:\s*(?:[|–:!?]| - )|$)/);
    return m ? tidy(m[1]) : "";
}

function fromText(text: string) {
    // Names stay on one line: a signature's "Lena" above "Beispielwerk GmbH" isn't part of it.
    const m = text.slice(0, 3_000).match(new RegExp(String.raw`(?:^|[^\S\n]|\()((?:[A-ZÄÖÜ0-9][\w&.\-]*[^\S\n]){0,4}?[A-ZÄÖÜ0-9][\w&.\-]*[^\S\n]${LEGAL})(?=[\s,.;)]|$)`, "m"));
    return m ? tidy(m[1]) : "";
}

function fromSender(name: string) {
    const cleaned = tidy(name.replace(/[|·•]/g, " ").replace(SENDER_NOISE, " "));
    if (!cleaned || NOT_A_COMPANY.test(cleaned)) return "";
    // "Anna Schmidt" is a person, not a company (unless it has a legal form).
    if (/^[A-ZÄÖÜ][a-zäöüß]+ [A-ZÄÖÜ][a-zäöüß]+$/.test(cleaned) && !new RegExp(LEGAL).test(cleaned)) return "";
    return cleaned;
}

function fromDomain(address: string) {
    const host = (address.split("@")[1] ?? "").toLowerCase();
    const labels = host.split(".").slice(0, -1).filter((l) => !/^(?:mail|email|e|m|msg|app|jobs?|careers?|karriere|recruiting|noreply|no-reply|notifications?|www|personio|join|softgarden|stepstone|greenhouse|greenhouse-mail|lever|myworkday|workday|successfactors|sapsf|smartrecruiters|onlyfy|recruitee|workable|teamtailor|ashbyhq|google|gmail|outlook|hotmail|gmx|web|t-online|us|eu|de)$/.test(l));
    const label = labels.pop();
    return label && label.length >= 3 ? label.charAt(0).toUpperCase() + label.slice(1) : "";
}

export function guessCompany(email: InboxEmail) {
    return (fromSubject(email.subject) || fromText(email.text) || fromSender(email.fromName) || fromDomain(email.fromAddress)).slice(0, 120);
}

export function guessPosition(email: InboxEmail) {
    const sources = [email.subject, email.text.slice(0, 2_000)];
    const patterns = [
        /\b(?:bewerbung|bewerben|application|applying|apply)\s+(?:als|as|for(?: the)?(?: (?:position|role)(?: of)?)?|für die (?:position|stelle)(?: als)?|auf die (?:position|stelle)(?: als)?)\s+["„“]?([^"„“\n]{3,100}?)["“”]?(?=\s+(?:bei|at|with|ist raus|zu bewerben|und dein|und ihr|and your)\b|\s*[|–!.,;(]\s|\s*$|\s+-\s)/i,
        /\b(?:position|stelle|role)\s+(?:als|as|of)\s+["„“]?([^"„“\n]{3,100}?)["“”]?(?=\s+(?:bei|at|zu bewerben|und|and)\b|\s*[|–!.,;]\s|\s*$|\s+-\s)/i,
    ];
    for (const source of sources) {
        for (const re of patterns) {
            const m = source.match(re);
            if (m && !/^(?:uns|dich|sie|ihnen|dir|the position|die position|diese position|this role)$/i.test(m[1].trim())) return tidy(m[1]).slice(0, 150);
        }
    }
    return "";
}
