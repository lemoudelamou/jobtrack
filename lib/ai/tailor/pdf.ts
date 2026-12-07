import type { CvEntry } from "./types";
import type { applyChoices } from "./apply";

type Cv = ReturnType<typeof applyChoices>;

/*
 * A clean one-column CV (A4) from the tailored structure. Built in the
 * browser with jsPDF; standard fonts cover German characters.
 */
const LABELS = {
    en: { profile: "Profile", skills: "Skills", experience: "Experience", projects: "Projects", education: "Education", languages: "Languages", cv: "Curriculum Vitae" },
    de: { profile: "Profil", skills: "Kenntnisse", experience: "Berufserfahrung", projects: "Projekte", education: "Ausbildung", languages: "Sprachen", cv: "Lebenslauf" },
};

/** German headings for a German CV. */
function isGerman(cv: Cv) {
    const sample = [cv.summary, ...cv.experience.flatMap((e) => e.bullets)].join(" ").toLowerCase();
    return (sample.match(/\b(und|mit|für|der|die|das|bei|von|zur|zum|sowie|im)\b/g)?.length ?? 0) >= 6;
}

export async function downloadCvPdf(cv: Cv, fileName: string) {
    const L = isGerman(cv) ? LABELS.de : LABELS.en;
    const { jsPDF } = await import("jspdf");
    const doc = new jsPDF({ unit: "mm", format: "a4" });

    const W = 210;
    const H = 297;
    const M = 18;
    const width = W - M * 2;
    const ink: [number, number, number] = [24, 24, 32];
    const muted: [number, number, number] = [96, 96, 112];
    const accent: [number, number, number] = [91, 61, 245];
    let y = M;

    const ensure = (needed: number) => {
        if (y + needed > H - M) {
            doc.addPage();
            y = M;
        }
    };

    const text = (value: string, size: number, opts: { bold?: boolean; color?: [number, number, number]; gap?: number; indent?: number } = {}) => {
        doc.setFont("helvetica", opts.bold ? "bold" : "normal");
        doc.setFontSize(size);
        doc.setTextColor(...(opts.color ?? ink));
        const lines = doc.splitTextToSize(value, width - (opts.indent ?? 0)) as string[];
        const lineHeight = size * 0.42;
        for (const line of lines) {
            ensure(lineHeight);
            doc.text(line, M + (opts.indent ?? 0), y);
            y += lineHeight;
        }
        y += opts.gap ?? 0;
    };

    const heading = (label: string) => {
        ensure(14);
        y += 3;
        doc.setFont("helvetica", "bold");
        doc.setFontSize(10.5);
        doc.setTextColor(...accent);
        doc.text(label.toUpperCase(), M, y);
        y += 1.6;
        doc.setDrawColor(...accent);
        doc.setLineWidth(0.3);
        doc.line(M, y, M + width, y);
        y += 5;
    };

    const entry = (item: CvEntry) => {
        ensure(12);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(10.5);
        doc.setTextColor(...ink);
        const right = [item.period, item.location].filter(Boolean).join(" · ");
        const rightWidth = right ? doc.getTextWidth(right) + 4 : 0;
        const titleLines = doc.splitTextToSize(item.title, width - rightWidth) as string[];
        doc.text(titleLines[0], M, y);
        if (right) {
            doc.setFont("helvetica", "normal");
            doc.setFontSize(9);
            doc.setTextColor(...muted);
            doc.text(right, M + width, y, { align: "right" });
        }
        y += 4.6;
        for (const extra of titleLines.slice(1)) text(extra, 10.5, { bold: true });
        if (item.organisation) text(item.organisation, 9.5, { color: muted, gap: 0.8 });
        for (const bullet of item.bullets) {
            const lines = doc.splitTextToSize(bullet, width - 5) as string[];
            doc.setFont("helvetica", "normal");
            doc.setFontSize(9.5);
            doc.setTextColor(...ink);
            lines.forEach((line, i) => {
                ensure(4.2);
                if (i === 0) doc.text("•", M + 1, y);
                doc.text(line, M + 5, y);
                y += 4.1;
            });
        }
        y += 2.5;
    };

    // Header
    text(cv.name || L.cv, 20, { bold: true, gap: 1 });
    if (cv.headline) text(cv.headline, 11, { color: accent, gap: 1 });
    if (cv.contact.length) text(cv.contact.join("  ·  "), 9, { color: muted, gap: 2 });

    if (cv.summary) {
        heading(L.profile);
        text(cv.summary, 10, { gap: 1 });
    }
    if (cv.skills.length) {
        heading(L.skills);
        text(cv.skills.join(" · "), 9.5, { gap: 1 });
    }
    if (cv.experience.length) {
        heading(L.experience);
        cv.experience.forEach(entry);
    }
    if (cv.projects.length) {
        heading(L.projects);
        cv.projects.forEach(entry);
    }
    if (cv.education.length) {
        heading(L.education);
        cv.education.forEach(entry);
    }
    if (cv.languages.length) {
        heading(L.languages);
        text(cv.languages.join(" · "), 9.5);
    }
    for (const section of cv.other) {
        heading(section.heading);
        text(section.items.join(" · "), 9.5);
    }

    doc.save(fileName);
}
