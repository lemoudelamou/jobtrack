import type { Classification, StatusKind } from "./types";

/*
 * What a company's email means for an application, from fixed phrases in
 * German and English. No AI: if no phrase fits, the email is ignored.
 *
 * Priority: offer > rejection > interview > confirmation. A rejection often
 * starts with "Vielen Dank für Ihre Bewerbung", and an invitation too.
 * Conditional sentences ("Falls wir Sie zu einem Gespräch einladen möchten…",
 * "should we decide not to…") don't count.
 */

const RULES: Record<StatusKind, RegExp[]> = {
    offer: [
        /(?:freuen uns|freue mich)(?: sehr| riesig| außerordentlich)?,? (?:ihnen|dir) (?:hiermit |heute )?(?:ein |unser |das |ihr |dein )?(?:schriftliches |offizielles )?(?:vertrags|arbeitsvertrags|arbeits)?angebot/i,
        /(?:möchten|würden|wollen) (?:ihnen|dir) (?:gerne |hiermit )?(?:die stelle|die position|eine (?:fest)?anstellung|einen arbeitsvertrag|ein (?:vertrags)?angebot) (?:anbieten|machen|unterbreiten)/i,
        /\bzusage für die (?:stelle|position)\b/i,
        /\b(?:pleased|happy|delighted|excited|thrilled) to (?:extend|offer|make) (?:you )?(?:an? |the |our )?(?:formal |written |official )?(?:job |employment )?offer/i,
        /\bwe(?:'d| would) (?:like|love) to offer you (?:the|a|this) (?:position|role|job)/i,
        /\b(?:your|the) offer letter\b/i,
    ],
    rejected: [
        /leider (?:müssen|mussten|können|konnten) wir (?:ihnen|dir|euch) (?:heute |hiermit )?(?:mitteilen|keine (?:positive )?(?:rückmeldung|zusage))/i,
        /(?:müssen|mussten|möchten) wir (?:ihnen|dir|euch) (?:heute |hiermit )?leider mitteilen/i,
        /leider (?:können|konnten|werden) wir (?:ihre|deine|sie|dich) (?:bewerbung )?(?:\S+ ){0,4}?nicht (?:weiter |länger )?(?:berücksichtigen|einladen|anbieten|in betracht ziehen|weiterverfolgen)/i,
        /entschieden,? (?:den|unseren|diesen) (?:bewerbungsprozess|prozess|auswahlprozess|bewerbungsverfahren) (?:mit (?:ihnen|dir|euch) )?nicht (?:weiter |länger )?(?:fortzusetzen|fortzuführen|weiterzuführen|weiterzuverfolgen)/i,
        /(?:bewerbung|kandidatur|bewerbungsprozess)\b[^.!?]{0,60}\bnicht (?:weiter |länger )?(?:fortsetzen|fortführen|weiterverfolgen|weiter verfolgen)\b/i,
        /(?:haben|hatten) uns (?:leider |nach (?:reiflicher|sorgfältiger) (?:überlegung|prüfung) )?(?:für (?:eine?n? )?(?:andere[nr]?|weitere[nr]?) (?:kandidat|bewerber|person)|gegen (?:ihre|deine) (?:bewerbung|kandidatur)|anders entschieden)/i,
        /(?:ihre|deine) (?:bewerbung|kandidatur) (?:(?:leider|derzeit|aktuell|momentan|diesmal|zurzeit) )*nicht (?:weiter |länger )?(?:berücksichtigen|verfolgen|in betracht ziehen|weiterverfolgen)/i,
        /\bnicht (?:in die engere auswahl|weiter berücksichtigt|für die (?:weitere|nächste) (?:runde|phase))/i,
        /\b(?:ihnen|dir) (?:leider )?keine (?:positive )?(?:rückmeldung|zusage) geben/i,
        /\b(?:stelle|position|vakanz) (?:wurde|ist|haben wir) (?:bereits |inzwischen |mittlerweile )?(?:anderweitig |intern )?(?:besetzt|vergeben)/i,
        /\bregret to inform you\b/i,
        /\b(?:decided|chosen|opted) (?:not )?to (?:move forward|proceed|pursue|progress|continue) with (?:other|another|a different|different|more suitable) (?:candidate|applicant|profile)/i,
        /\b(?:decided|chosen) not to (?:move forward|proceed|progress|continue) with your (?:application|candidacy)/i,
        /\b(?:have|has) decided not to (?:proceed|move forward|continue|pursue|progress)\b/i,
        /\b(?:will|would|won't|are) not (?:be )?(?:moving forward|proceeding|progressing|continuing) with your (?:application|candidacy)/i,
        /\bwon't be (?:moving forward|proceeding|progressing) with your/i,
        /\byou (?:have|were) not been selected\b|\bhave not been (?:shortlisted|selected)\b/i,
        /\b(?:position|role|vacancy) has (?:already |now )?been filled\b/i,
        /\bunfortunately,? (?:we|after careful|on this occasion|your (?:application|profile))/i,
    ],
    interview: [
        /(?:möchten|würden|wollen) (?:wir |ich )?(?:sie|dich|euch) (?:sehr |gerne |sehr gerne |herzlich |hiermit )*(?:zu|zum|zur) (?:einem |einer |unserem |unserer )?(?:\S+[- ]){0,3}(?:gespräch|vorstellungsgespräch|interview|kennenlernen|telefonat|call|termin|video-?call|videogespräch|telefoninterview)\S*(?: \S+){0,4}? einladen/i,
        /\b(?:laden|lade) (?:wir |ich )?(?:sie|dich|euch) (?:sehr |gerne |sehr gerne |herzlich |hiermit )*(?:zu|zum|zur) (?:einem |einer |unserem |unserer )?(?:\S+[- ]){0,3}(?:gespräch|vorstellungsgespräch|interview|kennenlernen|telefonat|call|videogespräch)\S*(?: \S+){0,4}? ein\b/i,
        /\beinladung (?:zu(?:m|r)?|für) (?:einem |einer |ein |unserem )?(?:\S+[- ]){0,2}(?:gespräch|vorstellungsgespräch|interview|kennenlernen|telefoninterview)/i,
        /\b(?:invite|inviting) you (?:to|for) (?:an? |the |our |a first |a second )?(?:\S+[- ]){0,3}(?:interview|call|conversation|chat|meeting|on-?site)/i,
        /\b(?:like|love|want) to (?:schedule|set up|arrange|book|have) (?:an? |the |a quick |a short )?(?:\w+[- ]){0,2}(?:interview|call|chat|conversation) with you/i,
        /\b(?:move|moving|advance|advancing) you (?:forward )?(?:to|into) the next (?:stage|round|step)/i,
        /\bnext (?:step|round|stage) (?:of (?:the|our) (?:process|interview)s? )?(?:is|would be|will be) an? (?:\w+[- ]){0,2}(?:interview|call)/i,
        /^(?:einladung|invitation|updated invitation|aktualisierte einladung): .*(?:interview|gespräch|kennenlernen)/im,
    ],
    applied: [
        /vielen dank für (?:ihre|deine|eure) bewerbung/i,
        /(?:ihre|deine) bewerbung (?:ist|wurde) (?:bei uns |soeben |erfolgreich )*(?:eingegangen|angekommen|übermittelt|versendet|versandt|zugestellt|eingereicht)/i,
        /\beingang (?:ihrer|deiner) bewerbung\b/i,
        /\b(?:deine|ihre) bewerbung (?:als .{1,120}? )?(?:ist raus|wurde (?:erfolgreich )?(?:verschickt|versendet|abgeschickt))/i,
        /\bwir haben (?:ihre|deine) bewerbung (?:erfolgreich |gut )?erhalten/i,
        /\bthank(?:s| you) (?:so much |very much )?for (?:your )?(?:application|applying)\b/i,
        /\bwe(?:'ve| have)? (?:successfully )?received your application\b/i,
        /\byour application (?:has been|was|is) (?:successfully )?(?:received|submitted|sent|delivered)\b/i,
        /\bapplication (?:received|confirmation|submitted)\b/i,
    ],
};

// Words that make the sentence hypothetical ("Sollten wir Sie zu einem Gespräch einladen…").
const CONDITIONAL = /\b(?:falls|sollten|sollte|wenn|sofern|ggf\.?|gegebenenfalls|eventuell|if|should|in case|whether|once|as soon as|sobald)\b/i;

function sentenceAt(text: string, index: number, length: number) {
    const before = text.slice(0, index);
    const start = Math.max(before.lastIndexOf("\n"), before.search(/[.!?]\s+[^.!?]*$/) + 1, 0);
    const after = text.slice(index + length);
    const endRel = after.search(/[.!?](?:\s|$)|\n/);
    const end = endRel === -1 ? text.length : index + length + endRel + 1;
    return text.slice(start, end).replace(/\s+/g, " ").trim().slice(0, 260);
}

function find(kind: StatusKind, text: string): string | null {
    for (const re of RULES[kind]) {
        const m = re.exec(text);
        if (!m || m.index === undefined) continue;
        const sentence = sentenceAt(text, m.index, m[0].length);
        // Hypothetical phrasing in the same sentence, before the match, doesn't count.
        const lead = sentence.slice(0, Math.max(0, sentence.toLowerCase().indexOf(m[0].toLowerCase().slice(0, 12))));
        if ((kind === "interview" || kind === "rejected" || kind === "offer") && CONDITIONAL.test(lead)) continue;
        // "Unfortunately we need to reschedule our call" is not a rejection.
        if (kind === "rejected" && /reschedul|verschieb|neuen termin|new (?:time|date|slot)|move (?:our|the) (?:call|interview|meeting)/i.test(sentence)) continue;
        return sentence;
    }
    return null;
}

export function classify(subject: string, text: string): Classification | null {
    // The subject counts too ("Absage", "Einladung: Interview …").
    const all = `${subject}\n${text}`.slice(0, 12_000);
    for (const kind of ["offer", "rejected", "interview", "applied"] as StatusKind[]) {
        const evidence = find(kind, all);
        if (evidence) return { kind, evidence };
    }
    // Subjects that say it plainly.
    if (/^(?:re: |aw: |fwd?: )?(?:ihr |dein |your )?(?:vertragsangebot|arbeitsvertragsangebot|job offer|offer letter|employment offer)\b/i.test(subject)) {
        return { kind: "offer", evidence: subject };
    }
    // A subject that is plainly a rejection.
    if (/^(?:re: |aw: )?(?:absage|ihre bewerbung[^a-z]*absage|application update: unsuccessful)\b/i.test(subject)) {
        return { kind: "rejected", evidence: subject };
    }
    return null;
}
