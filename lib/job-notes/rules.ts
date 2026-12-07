import { htmlToText } from "@/lib/job-import";
import type { JobAdNotes } from "@/lib/ai/job-notes/types";

/*
 * Quick notes from a job ad, without AI: instant, free, never invents
 * anything (every point is the ad's own text).
 *
 *   1. Split the ad into sections by its headings ("Ihre Aufgaben", "Your
 *      profile", "Wir bieten", ...) and take the points under each.
 *   2. Find the facts (contract, work mode, salary, hours, start, level,
 *      languages, tech) with patterns over the whole text.
 */

export type QuickNotes = JobAdNotes & {
    /** False when the ad had no recognisable sections (the notes are thin). */
    structured: boolean;
};

type Section = "about" | "responsibilities" | "mustHave" | "niceToHave" | "benefits" | "howToApply";

/* ----------------------------- headings ----------------------------- */

// Checked in this order: the first match wins.
const HEADINGS: Array<[Section, RegExp]> = [
    // Tech is read from the whole ad, so a "Tech stack" list is skipped as a section.
    ["about", /^(?:our |unser(?:e|en)? |the )?(?:tech(?:nology)?[- ]?stack|technolog(?:ies|ien)|tools(?: (?:&|and|und) technolog\w+)?)$/i],
    ["niceToHave", /nice[- ]to[- ]have|good[- ]to[- ]have|von vorteil|wünschenswert|\bbonus|plus ?points?|pluspunkte|wäre (?:schön|toll|ein plus)|extrapunkte|what would be great|it'?s a plus|^(?:as )?an? (?:big )?plus$|^plus$|^bonus$/i],
    ["benefits", /wir bieten|was wir (?:dir |ihnen |euch )?bieten|unser angebot|benefits?|what we offer|we offer|\bperks|(?:deine|ihre|eure) vorteile|das bieten wir|darauf kannst du dich freuen|darauf können sie sich freuen|why (?:join|us|you'?ll love)|what'?s in it for you|unsere leistungen|warum (?:wir|du zu uns)|what you get|what we provide/i],
    ["howToApply", /bewerb|how to apply|application process|hiring process|recruiting process|interview process|ansprechpartner|kontakt|interesse geweckt|next steps|klingt gut|apply now|so geht es weiter|haben wir (?:dein|ihr) interesse/i],
    ["mustHave", /profil|qualifikation|anforderung|was (?:du|sie|ihr) mitbring|(?:das )?bringst du mit|bringen sie mit|das zeichnet (?:dich|sie) aus|what you(?:'ll)? bring|you bring|requirements?|qualifications?|who you are|what we(?:'re| are) looking for|must[- ]have|voraussetzung|(?:your|deine|ihre) (?:skills|expertise|experience|background)|\bskills|experience|erfahrung|kenntnisse|about you|über dich|über sie|you have|what you need|ideal(?:e)? (?:candidate|experiences?|profile)|dein know-how|you are|du bist|du hast|sie haben|talente?\b|stärken|what makes you/i],
    ["responsibilities", /aufgaben|tätigkeit|was (?:dich|sie) erwartet|(?:deine|ihre) rolle|your (?:role|tasks|responsibilities|mission|impact|day)|what you(?:'ll| will) (?:do|be doing|work on)|responsibilit|the role|\brole\b|mission|day[- ]to[- ]day|\bfocus\b|das erwartet|aufgabengebiet|verantwortung|in this role|(?:your|dein|ihr) job|was du bewegst|was du tun wirst|what to expect|the job|stellenbeschreibung|job description/i],
    ["about", /über uns|about (?:us|the company|the team|[a-z]+ ?(?:gmbh|ag|se)?$)|wer wir sind|who we are|das unternehmen|unternehmensprofil|our company|the company|das team|our team|the team/i],
];

// Words that mark a line as a point, not a heading ("Erfahrung mit Python").
const CONTENT_WORDS = /\b(?:mit|with|in|im|von|of|für|for|bei|using|zur|zum|on|auf|an|as|als|durch|via|from|to the)\b/i;

function headingOf(line: string, allowUnknown = true): Section | null {
    const text = line.replace(/[:：]\s*$/, "").replace(/^[#*\s\-–•]+|[*\s]+$/g, "").trim();
    if (!text || text.length > 60) return null;
    const colon = /[:：]\s*$/.test(line);
    const words = text.split(/\s+/).length;
    if (/[.!;,]$/.test(text)) return null;
    if (/^(?:as )?an? (?:big )?plus$/i.test(text)) return "niceToHave";
    if (!colon) {
        if (words > 7) return null;
        // "Erfahrung mit Python" is a point; "Was du mitbringst" is a heading.
        if (CONTENT_WORDS.test(text) && !/^(?:about|über)\b/i.test(text) && !HEADINGS.some(([, re]) => re.test(text) && /\?$/.test(text))) {
            if (!/what you(?:'ll| will)? (?:bring|do|get)|was (?:du|sie) (?:mitbring|erwartet)/i.test(text)) return null;
        }
    }
    for (const [section, re] of HEADINGS) {
        const m = text.match(re);
        if (!m || m.index === undefined) continue;
        // The keyword must open the heading ("Ihr Profil", "What we offer"), not end a
        // point ("Führerschein Klasse B wünschenswert"). Questions are fine anywhere.
        const before = text.slice(0, m.index).trim();
        if (!colon && !/\?$/.test(text) && before && before.split(/\s+/).length > 2) continue;
        return section;
    }
    // An unknown short heading with a colon ("Why Quantum-Systems:") still ends
    // the previous section; what follows is ignored.
    return allowUnknown && colon && words <= 6 ? "about" : null;
}

const SENTENCE_START = /^(?:Du|Sie|Wir|Ihr|Dein|Deine|Ihre|Unser|Unsere|Als|Bei|Dabei|In|Mit|Für|Neben|Zu|Zum|Zur|Seit|Hier|Heute|Gemeinsam|Wenn|Ob|Egal|Das|Die|Der|Ein|Eine|You|We|We're|Your|Our|As|At|With|The|This|Since|Here|Join|Every|A|An)\b/;

function splitGluedHeading(line: string): { section: Section; rest: string } | null {
    // "Corporate Benefits: Your opportunity …" is a labelled point, not a glued heading.
    if (line.length < 40 || /^[^:#]{3,45}:\s/.test(line)) return null;
    const words = line.split(/\s+/);
    for (let k = 1; k <= 4 && k < words.length - 3; k++) {
        const prefix = words.slice(0, k).join(" ");
        if (/[#?:!.,]/.test(prefix)) break;
        const rest = words.slice(k).join(" ");
        if (!SENTENCE_START.test(rest) && !/^#\w/.test(rest)) continue;
        const section = headingOf(`${prefix}:`, false);
        if (section) return { section, rest };
    }
    return null;
}

/* ------------------------------ helpers ------------------------------ */

const BULLET = /^[\s•·▪●◦○■□►▶➤✓✔☑\-–—*+]+|^\(?\d{1,2}[.)]\s+/;

function cleanItem(line: string) {
    let item = line.replace(BULLET, "").replace(/\s+/g, " ").replace(/\s+([,.;:!?)])/g, "$1").replace(/\\$/, "").trim();
    if (item.length > 200) {
        const cut = item.slice(0, 200);
        const stop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("; "));
        item = stop > 80 ? cut.slice(0, stop + 1) : `${cut.slice(0, cut.lastIndexOf(" "))}…`;
    }
    return item;
}

// Job-board footers and buttons that end up in the ad text.
const NOISE = /^find jobs\b|\barbeitnow\b|^(?:apply|bewirb dich|jetzt bewerben)(?: now| here| jetzt)?!?$|^share (?:this )?job|^teilen$|cookie/i;

const FACT_LINE = /^(?:start|beginn|eintritt|standort|location|arbeitsort|einsatzort|vertragsart|anstellungsart|arbeitszeit|gehalt|salary|vergütung)\s*:/i;

/** "Company pension scheme: We support you…" -> "Company pension scheme". */
function shortLabel(item: string) {
    const m = item.match(/^([^:]{3,45}):\s+(.{25,})$/);
    if (!m || m[1].split(/\s+/).length > 6) return item;
    // "#HybridFlex: Passe deine Arbeitszeiten an …" -> the first sentence instead.
    if (m[1].trim().startsWith("#")) return cleanItem(m[2].split(/(?<=[.!?])\s+/)[0]);
    return m[1].trim();
}

/** Long paragraphs become sentences, so a prose section still yields points. */
function pointsFrom(lines: string[]) {
    const out: string[] = [];
    for (const line of lines) {
        if (line.length > 240 && !BULLET.test(line)) {
            out.push(...line.split(/(?<=[.!?])\s+(?=[A-ZÄÖÜ])/));
        } else {
            out.push(line);
        }
    }
    return out
        .map(cleanItem)
        .filter((item) => item.length >= 6 && !/^\(?[mwfd/ix*]+\)?$/i.test(item) && !/[:：]$/.test(item) && !FACT_LINE.test(item) && !NOISE.test(item));
}

const unique = (items: string[]) => {
    const seen = new Set<string>();
    return items.filter((item) => {
        const key = item.toLowerCase().replace(/\W+/g, "");
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });
};

const NICE_IN_LINE = /von vorteil|wünschenswert|idealerweise|nice[- ]to[- ]have|(?:is|are|would be) a (?:big )?plus|\bideally\b|\bpreferred\b|\bbonus\b|wäre (?:schön|toll|super)|gerne auch|optional|\bein plus\b|pluspunkt/i;

function sentenceAround(text: string, index: number) {
    const start = Math.max(text.lastIndexOf("\n", index), text.lastIndexOf(". ", index) + 1, 0);
    const endNl = text.indexOf("\n", index);
    const endDot = text.indexOf(". ", index);
    const ends = [endNl, endDot].filter((n) => n !== -1);
    const end = ends.length ? Math.min(...ends) : text.length;
    return cleanItem(text.slice(start, end + (end === endDot ? 1 : 0)));
}

/* ------------------------------- facts ------------------------------- */

function contract(text: string, title: string) {
    text = `${title}\n${text}`;
    const out: string[] = [];
    const add = (re: RegExp, label: string) => re.test(text) && !out.includes(label) && out.push(label);
    add(/\bvollzeit|\bfull[- ]?time\b/i, "Full-time");
    add(/\bteilzeit|\bpart[- ]?time\b/i, "Part-time");
    add(/\bunbefristet|\bpermanent (?:position|contract|role|employment)|\bfest(?:anstellung| angestellt)|\bopen[- ]ended/i, "Permanent");
    const fixed = text.match(/\bbefristet(?:e[nr]?)?(?: (?:auf|für) (\d+ (?:Monate|Jahre)))?|\bfixed[- ]term(?: contract)?(?: (?:of|for) (\d+ (?:months|years)))?|\btemporary (?:position|contract)/i);
    if (fixed && !/\bunbefristet/i.test(fixed[0])) out.push(fixed[1] || fixed[2] ? `Fixed-term (${fixed[1] ?? fixed[2]})` : "Fixed-term");
    add(/\bwerkstudent|working student/i, "Working student");
    add(/\bpraktik(?:um|ant)|\binternship\b/i, "Internship");
    add(/\bfreelance|\bfreiberuf/i, "Freelance");
    add(/\btrainee(?:programm|ship)?\b/i, "Trainee");
    add(/\bminijob\b/i, "Mini-job");
    if (/\bausbildung (?:zum|zur)\b|\bausbildungsplatz|\bazubi|\bapprenticeship\b/i.test(text)) out.push("Apprenticeship");
    return out.join(", ");
}

function workMode(text: string) {
    const days = text.match(/(?:bis zu |up to )?(\d(?:\s*[-–]\s*\d)?)\s*(?:tage?|days?)\b[^.\n]{0,30}?(?:remote|home ?office|mobil|von zuhause|from home)/i)
        ?? text.match(/(?:remote|home ?office|mobil(?:es arbeiten)?)[^.\n]{0,25}?(\d(?:\s*[-–]\s*\d)?)\s*(?:tage?|days?)\b/i);
    const officeDays = text.match(/(\d(?:\s*[-–]\s*\d)?)\s*(?:tage?|days?)\b[^.\n]{0,25}?(?:im büro|in the office|vor ort|on[- ]?site|präsenz)/i);
    if (/\b(?:100\s?%\s?remote|fully remote|full[- ]remote|remote[- ]first|remote[- ]only|komplett remote|vollständig remote|ausschließlich remote|work from anywhere|ortsunabhängig)\b/i.test(text)) return "Remote";
    if (/\bhybrid|home ?office|mobile[ns]? arbeit|mobile work|work from home|teilweise remote|remote[- ](?:option|möglich|possible|days?|tage)|remote work(?:ing)? (?:is )?(?:possible|available|option)/i.test(text)) {
        if (days) return `Hybrid (up to ${days[1].replace(/\s+/g, "")} days remote)`;
        if (officeDays) return `Hybrid (${officeDays[1].replace(/\s+/g, "")} days in the office)`;
        return "Hybrid / home office possible";
    }
    const onsite = text.split(/\n|(?<=[.!?])\s+/).find((s) => /\bvor ort\b|\bon[- ]?site\b|präsenz(?:pflicht|tätigkeit)/i.test(s));
    if (onsite && !/interview|vorstellungsgespräch|kennenlernen|meeting/i.test(onsite)) return "On-site";
    return "";
}

function level(text: string, title: string) {
    const parts: string[] = [];
    const t = title.match(/\b(senior|sr\.|junior|jr\.|lead|principal|staff|head of|werkstudent|working student|praktikant|intern|trainee|mid[- ]level|berufseinsteiger|entry[- ]level|graduate|absolvent)\b/i);
    if (t) {
        const map: Record<string, string> = { "sr.": "Senior", "jr.": "Junior", werkstudent: "Working student", praktikant: "Intern", berufseinsteiger: "Entry level", absolvent: "Graduate" };
        const key = t[1].toLowerCase();
        parts.push(map[key] ?? t[1][0].toUpperCase() + t[1].slice(1).toLowerCase());
    }
    const years =
        text.match(/(?:mindestens |at least |min\. ?)?(\d{1,2})\s*\+?\s*(?:(?:-|–|bis|to)\s*(\d{1,2})\s*)?\+?\s*(?:jahre?n?|years?|yrs)\b(?:[^.\n]{0,40}?)(?:berufserfahrung|erfahrung|experience|professional)/i);
    if (years) parts.push(years[2] ? `${years[1]}–${years[2]} years' experience` : `${years[1]}+ years' experience`);
    else if (/mehrjährige|several years|multiple years|langjährige/i.test(text)) parts.push("Several years' experience");
    else if (/berufseinsteiger|keine berufserfahrung|no (?:prior )?experience (?:required|needed)|entry[- ]level|first (?:professional )?experience|erste berufserfahrung/i.test(text) && !parts.length) parts.push("Entry level");
    return parts.join(" · ");
}

function hours(text: string) {
    const m = text.match(/(\d{1,2}(?:[.,]\d)?)\s*(?:(?:-|–|bis)\s*(\d{1,2}(?:[.,]\d)?)\s*)?(?:-?\s*)(?:std\.?|stunden|hours|h)\b\s*(?:\/|pro|per|in der|a|je|-)?\s*(?:woche|week|wk)/i);
    if (m) return `${m[2] ? `${m[1]}–${m[2]}` : m[1]} hours/week`;
    const pct = text.match(/\b(\d{2,3})\s*(?:-|–|bis)?\s*(\d{2,3})?\s*%\s*(?:pensum|teilzeit|part[- ]time|workload)/i);
    return pct ? `${pct[2] ? `${pct[1]}–${pct[2]}` : pct[1]}%` : "";
}

const MONTHS = "januar|februar|märz|april|mai|juni|juli|august|september|oktober|november|dezember|january|february|march|may|june|july|october|december";

function start(text: string) {
    const asap = text.match(/\b(ab sofort|zum nächstmöglichen zeitpunkt|nächstmöglich|as soon as possible|\basap\b|immediate(?:ly| start))/i);
    const dated = text.match(new RegExp(`(?<!bis\\s(?:zum\\s|spätestens\\s)?)\\b(?:ab|start(?:ing|termin|datum)?:?|starting (?:on|from)|beginn:?|eintritt(?:stermin)?:?(?: zum)?)\\s+(?:dem\\s+|on\\s+)?((?:\\d{1,2}\\.\\s?\\d{1,2}\\.\\s?\\d{2,4})|(?:\\d{1,2}\\.?\\s+)?(?:${MONTHS})\\s+\\d{4})`, "i"));
    if (dated) return dated[1];
    if (asap) return /sofort|asap|soon|immediate|nächstmöglich/i.test(asap[1]) ? (/[äöü]|sofort|nächst/i.test(asap[1]) ? `${asap[1][0].toUpperCase()}${asap[1].slice(1)}` : "As soon as possible") : "";
    return "";
}

function salary(text: string) {
    const amount = String.raw`\d{2,3}(?:[.,\s]\d{3}|\s?[kK])(?:[.,]\d{2})?`;
    const cur = String.raw`(?:€|EUR|Euro)`;
    const re = new RegExp(
        String.raw`(?:${cur}\s?${amount}(?:\s*(?:-|–|bis|to)\s*${cur}?\s?${amount})?|${amount}\s*${cur}?\s*(?:-|–|bis|to)\s*${amount}\s*${cur}|${amount}\s*${cur})` +
            String.raw`(?:\s*(?:brutto|gross|netto))?(?:\s*(?:pro jahr|jährlich|im jahr|p\.\s?a\.|per (?:year|annum)|annually|\/\s?jahr|\/\s?year|pro monat|monatlich|per month|\/\s?monat))?`,
        "i",
    );
    const m = text.match(re);
    if (m) return m[0].replace(/\s+/g, " ").trim();
    const hourly = text.match(new RegExp(String.raw`\d{2}(?:[.,]\d{2})?\s*${cur}\s*(?:\/|pro|per)\s*(?:std\.?|stunde|hour|h)\b`, "i"));
    if (hourly) return hourly[0];
    return /\btarif(?:vertrag|lich|gebunden)|\bTV(?:öD|-L|-H)\b|\bE ?\d{1,2}\b(?= TV)/i.test(text) ? (text.match(/\b(TVöD|TV-L|TV-H)(?:[^.\n]{0,20}?\bE ?\d{1,2}\b)?/)?.[0] ?? "Collective agreement (Tarif)") : "";
}

/* ---------------------------- languages ---------------------------- */

const LANGS: Array<[string, RegExp]> = [
    ["German", /\b(?:deutsch(?!land|en? (?:markt|unternehmen))|german(?!y))/i],
    ["English", /\b(?:englisch|english)/i],
    ["French", /\b(?:französisch|french)/i],
    ["Spanish", /\b(?:spanisch|spanish)/i],
    ["Italian", /\b(?:italienisch|italian)/i],
    ["Dutch", /\b(?:niederländisch|dutch)/i],
    ["Polish", /\b(?:polnisch|polish)\b/i],
    ["Arabic", /\b(?:arabisch|arabic)/i],
    ["Turkish", /\b(?:türkisch|turkish)/i],
];
const SKILL_CONTEXT = /kenntnisse|sprach|skills?|speak|spoken|written|level|fluent|fließend|fliessend|verhandlungssicher|muttersprach|native|proficien|\b[ABC][12]\b|in wort und schrift|communication/i;
const LEVELS: Array<[RegExp, string]> = [
    [/\b([ABC][12])\b/, "$1"],
    [/muttersprach|native/i, "native"],
    [/verhandlungssicher|business[- ]fluent|business[- ]level/i, "business fluent"],
    [/fließend|fliessend|fluent/i, "fluent"],
    [/sehr gute?|very good|excellent|advanced|strong/i, "very good"],
    [/grundkenntnisse|basic/i, "basic"],
    [/\bgute?\b|\bgood\b/i, "good"],
];

function languages(text: string) {
    const out: string[] = [];
    const sentences = text.split(/\n|(?<=[.!?])\s+/);
    for (const [name, re] of LANGS) {
        const sentence = sentences.find((s) => re.test(s) && SKILL_CONTEXT.test(s));
        if (!sentence) continue;
        // The level closest to the language name ("Sehr gute Deutsch- und gute Englischkenntnisse").
        const nameMatch = sentence.match(re)!;
        const at = nameMatch.index ?? 0;
        const end = at + nameMatch[0].length;
        let lvl = "";
        let best = 90;
        for (const [l, label] of LEVELS) {
            for (const m of sentence.matchAll(new RegExp(l.source, `${l.flags.replace("g", "")}g`))) {
                const mStart = m.index ?? 0;
                const mEnd = mStart + m[0].length;
                const distance = mEnd <= at ? at - mEnd : mStart >= end ? mStart - end + 5 : 0;
                if (distance < best) {
                    best = distance;
                    lvl = label.replace("$1", m[1] ?? "");
                }
            }
        }
        const optional = /von vorteil|wünschenswert|plus|nice to have|ideally|idealerweise/i.test(sentence) ? ", a plus" : "";
        out.push(lvl ? `${name} (${lvl}${optional})` : `${name}${optional ? " (a plus)" : ""}`);
    }
    return out.slice(0, 4);
}

/* ------------------------------- tech ------------------------------- */

// [label, pattern]; case-sensitive where the word is also an ordinary word.
const TECH: Array<[string, RegExp]> = (
    [
        ["Python"], ["Java"], ["JavaScript"], ["TypeScript"], ["Kotlin"], ["Scala"], ["Rust", true], ["Ruby"], ["PHP"], ["Perl"], ["Swift", true],
        ["SwiftUI"], ["Objective-C"], ["Dart"], ["Elixir"], ["Haskell"], ["Lua"], ["MATLAB"], ["Julia", true], ["Fortran"], ["COBOL"], ["ABAP"],
        ["C++", false, /(?<![\w+#])C\+\+(?![\w+])/], ["C#", false, /(?<![\w+#])C#(?!\w)/], ["C", false, /(?<![\w+#/.])C(?=\s*(?:\/|,|und |and |oder |or )\s*C\+\+)|(?<=C\+\+\s*(?:\/|,|und|and|oder|or)\s*)C(?![\w+#])/],
        ["Go", false, /\bGolang\b|(?<=[,(/]\s?)Go(?=[,)/\s])(?! (?:to|live|ahead)\b)/], ["R", false, /(?<=[,(/]\s?)R(?=[,)/])/], [".NET", false, /(?<![\w.])\.NET\b|\bdotnet\b/i],
        ["SQL", false, /(?<![\w-])SQL(?![\w-])/], ["NoSQL"], ["PostgreSQL", false, /\bPostgre(?:SQL|s)\b/i], ["MySQL"], ["MariaDB"], ["SQLite"], ["Oracle", true], ["MongoDB"], ["Redis"],
        ["Elasticsearch"], ["Cassandra"], ["DynamoDB"], ["Snowflake", true], ["BigQuery"], ["Databricks"], ["Supabase"], ["Firebase"],
        ["React", false, /\bReact(?:\.js|JS)?\b(?! (?:to|on|quickly|fast)\b)/], ["React Native"], ["Next.js", false, /\bNext\.?js\b/i], ["Angular"], ["Vue", false, /\bVue(?:\.js)?\b/i], ["Svelte"], ["Node.js", false, /\bNode(?:\.js|JS)\b|\bNode\b(?=[,/ ](?:and|und|or|\/|,|Express))/],
        ["Express", true], ["NestJS"], ["Django"], ["Flask", true], ["FastAPI"], ["Spring Boot", false, /\bSpring(?: Boot)?\b(?= ?(?:Boot|Framework|,|\/|and|und))/], ["Hibernate"], ["Laravel"], ["Symfony"], ["Rails", false, /\b(?:Ruby on )?Rails\b/], [".NET Core", false, /\.NET Core\b/],
        ["Blazor"], ["WPF"], ["Qt", true], ["GraphQL"], ["REST", false, /\bREST(?:ful)?\b(?:[- ]?APIs?)?/], ["gRPC"], ["Kafka"], ["RabbitMQ"], ["MQTT"], ["OPC UA", false, /\bOPC[- ]UA\b/i],
        ["HTML"], ["CSS"], ["Sass", true], ["Tailwind"], ["Redux"], ["Webpack"], ["Vite", true], ["jQuery"],
        ["Docker"], ["Kubernetes", false, /\bKubernetes\b|\bK8s\b/i], ["Helm", true], ["Terraform"], ["Ansible"], ["Puppet", true], ["Chef", true], ["Jenkins"], ["GitLab", false, /\bGitLab(?: CI)?\b/i], ["GitHub Actions"],
        ["CI/CD", false, /\bCI\s?\/\s?CD\b/i], ["Git", false, /\bGit\b(?!Hub|Lab)/], ["AWS", false, /\bAWS\b|Amazon Web Services/], ["Azure", true], ["GCP", false, /\bGCP\b|Google Cloud/], ["Linux"], ["Unix", true], ["Windows", true], ["Bash"], ["PowerShell"],
        ["Yocto"], ["Buildroot"], ["RTOS", false, /\b(?:Free)?RTOS\b/], ["Embedded C"], ["VHDL"], ["Verilog"], ["FPGA"], ["ARM", true], ["CAN", false, /\bCAN(?:[- ]?(?:Bus|FD|open))?\b/], ["AUTOSAR"], ["ROS", false, /\bROS ?2?\b/],
        ["GDB"], ["Simulink"], ["LabVIEW"], ["PLC", false, /\bPLC\b|\bSPS\b/], ["TwinCAT"], ["Siemens TIA", false, /\bTIA[- ]Portal\b/i],
        ["TensorFlow"], ["PyTorch"], ["scikit-learn", false, /scikit[- ]learn|sklearn/i], ["Pandas", true], ["NumPy"], ["Spark", true], ["Hadoop"], ["Airflow"], ["dbt", false, /\bdbt\b/], ["LLM", false, /\bLLMs?\b/],
        ["LangChain"], ["OpenAI", true], ["Machine Learning", false, /\bmachine learning\b|\bmaschinelles lernen\b/i], ["Computer Vision", false, /computer vision/i], ["NLP", true],
        ["Power BI", false, /\bPower ?BI\b/i], ["Tableau"], ["Excel", true], ["SAP", false, /\bSAP\b(?: (?:S\/4HANA|HANA|ERP|FI|CO|MM|SD))?/], ["Salesforce"], ["Jira"], ["Confluence"], ["Figma"], ["Sketch", true],
        ["Selenium"], ["Cypress"], ["Playwright"], ["Jest", true], ["JUnit"], ["pytest"], ["Prometheus"], ["Grafana"], ["Datadog"], ["Nginx"], ["Apache", true],
        ["iOS", true], ["Android", true], ["Flutter"], ["Unity", true], ["Unreal"], ["Scrum", true], ["Kanban", true],
        ["Agile", false, /\bagile[nrs]?\s+(?:development|methods?|methodolog\w*|environment|teams?|umfeld|arbeitsweise|methoden|entwicklung|practices|projektmanagement|software)\b|\bagil(?:e|en)? (?:arbeiten|working)\b/i],
    ] as Array<[string, boolean?, RegExp?]>
).map(([label, caseSensitive, pattern]) => {
    if (pattern) return [label, pattern];
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return [label, new RegExp(`(?<![\\w+#.-])${escaped}(?![\\w+#-])`, caseSensitive ? "" : "i")];
});

function techStack(text: string) {
    const found: Array<[number, string]> = [];
    for (const [label, re] of TECH) {
        const at = text.search(re);
        if (at !== -1) found.push([at, label]);
    }
    // ".NET Core" makes ".NET" redundant, "React Native" doesn't replace React.
    const labels = found.sort((a, b) => a[0] - b[0]).map(([, l]) => l);
    return labels.filter((l) => !(l === ".NET" && labels.includes(".NET Core"))).slice(0, 18);
}

/* ---------------------------- worth noting ---------------------------- */

const NOTABLE = [
    /reisebereitschaft|dienstreisen|willingness to travel|travel(?:ling)? (?:is )?(?:required|up to|\d)|\d+\s?% (?:travel|reise)/i,
    /schicht(?:dienst|arbeit|betrieb)|shift (?:work|pattern)|night shifts?|nachtarbeit|wochenendarbeit|weekend work/i,
    /rufbereitschaft|bereitschaftsdienst|on[- ]call/i,
    /führerschein|driving licen[cs]e|driver'?s licen[cs]e/i,
    /sicherheitsüberprüfung|security clearance|\bÜ[123]\b|sicherheitsbescheid/i,
    /arbeitserlaubnis|work permit|visa sponsorship|no visa|right to work|aufenthaltstitel/i,
    /staatsangehörigkeit|citizenship|eu[- ]bürger/i,
    /relocation|umzugs?(?:unterstützung|bereitschaft)/i,
    /probezeit|probation(?:ary)? period/i,
    /polizeiliches führungszeugnis|criminal record|background check/i,
];

function worthNoting(text: string) {
    const out: string[] = [];
    for (const re of NOTABLE) {
        const at = text.search(re);
        if (at !== -1) out.push(sentenceAround(text, at));
    }
    return unique(out).slice(0, 5);
}

/* ------------------------------- main ------------------------------- */

function adLanguage(text: string) {
    const de = (text.match(/\b(?:und|der|die|das|wir|sie|du|mit|für|ist|bei|eine?n?)\b/gi) ?? []).length;
    const en = (text.match(/\b(?:and|the|we|you|with|for|is|are|our|your|a)\b/gi) ?? []).length;
    return de > en ? "German" : "English";
}

export function quickNotes(rawAd: string, job: { position: string }): QuickNotes {
    const text = (/<\/?(?:p|div|li|ul|br|h\d|strong|span)\b/i.test(rawAd) ? htmlToText(rawAd) : rawAd)
        .replace(/\r/g, "")
        .replace(/[ \t]+/g, " ")
        .replace(/ ?• ?/g, "\n• ")
        .trim();
    const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);

    const sections: Record<Section, string[]> = { about: [], responsibilities: [], mustHave: [], niceToHave: [], benefits: [], howToApply: [] };
    const intro: string[] = [];
    let current: Section | null = null;
    let headings = 0;

    for (const raw of lines) {
        let line = raw;
        // "Deine Mission Du entwickelst ..." -> heading "Deine Mission" + point.
        const glued = splitGluedHeading(line);
        if (glued) {
            current = glued.section;
            headings++;
            line = glued.rest;
        }
        const heading = glued ? null : headingOf(line);
        if (heading) {
            current = heading;
            headings++;
            // "Aufgaben: Entwicklung von ..." keeps the text after the colon.
            continue;
        }
        const inline = line.match(/^([^:]{3,40}):\s+(.{20,})$/);
        if (inline && !current) {
            const h = headingOf(`${inline[1]}:`);
            if (h) {
                current = h;
                headings++;
                sections[h].push(inline[2]);
                continue;
            }
        }
        if (current) sections[current].push(line);
        else intro.push(line);
    }

    const must = pointsFrom(sections.mustHave);
    const nice = [...pointsFrom(sections.niceToHave), ...must.filter((m) => NICE_IN_LINE.test(m))];
    const summarySource = [...intro, ...sections.about].join(" ");
    const summary =
        summarySource
            .split(/(?<=[.!?])\s+/)
            .find((s) => /\b(?:suchen|sucht|looking for|join(?:ing)? (?:our|the|us)|verstärk\w*|you will|you'll|du wirst|sie werden|du willst|werde teil|become part)\b/i.test(s) && s.length <= 300)
            ?.replace(/\s+([,.;:!?)])/g, "$1")
            .trim() ?? "";

    const apply = pointsFrom(sections.howToApply);
    const deadline = text.match(new RegExp(`\\b(?:bewerbungsfrist|bewerbungsschluss|deadline|apply by|bis (?:zum |spätestens )?|until )\\s*:?\\s*((?:\\d{1,2}\\.\\s?\\d{1,2}\\.\\s?\\d{2,4})|(?:\\d{1,2}\\.?\\s+)?(?:${MONTHS})\\s+\\d{4})`, "i"));
    const reference = text.match(/\b(?:kennziffer|kennnummer|referenznummer|referenz|job[- ]?id|reference(?: number)?|ref\.?(?: no\.?)?|stellen-?id)\s*[:#.]?\s*([A-Z0-9][A-Z0-9-_/]{2,})/i);
    const expectations = /gehaltsvorstellung|salary expectations?/i.test(text) ? ["Asks for your salary expectations"] : [];
    const howToApply = unique([
        ...(deadline ? [`Apply by ${deadline[1]}`] : []),
        ...(reference ? [`Reference: ${reference[1]}`] : []),
        ...expectations,
        ...apply,
    ]).slice(0, 5);

    const notes: QuickNotes = {
        structured: headings > 0,
        adLanguage: adLanguage(text),
        summary,
        facts: {
            contract: contract(text, job.position),
            workMode: workMode(text),
            level: level(text, job.position),
            hours: hours(text),
            start: start(text),
            salary: salary(text),
        },
        responsibilities: unique(pointsFrom(sections.responsibilities)).slice(0, 8),
        mustHave: unique(must.filter((m) => !NICE_IN_LINE.test(m))).slice(0, 8),
        niceToHave: unique(nice).slice(0, 6),
        techStack: techStack(text),
        languages: languages(text),
        // Shorten "Label: long explanation" before long lines are split into sentences.
        benefits: unique(pointsFrom(sections.benefits.map(shortLabel)).map(shortLabel)).slice(0, 8),
        howToApply,
        worthNoting: [],
    };
    const listed = new Set([...notes.mustHave, ...notes.niceToHave, ...notes.benefits, ...notes.responsibilities]);
    notes.worthNoting = worthNoting(text).filter((w) => !listed.has(w));
    return notes;
}
