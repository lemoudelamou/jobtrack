"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowDown, Check, Copy, Download, FileText, LoaderCircle, RefreshCw, Sparkles, X } from "lucide-react";

import { api, ApiError } from "@/lib/api/client";
import { applyChoices, changesAsText, type Choices } from "@/lib/ai/tailor/apply";
import type { SavedTailoring } from "@/lib/ai/tailor/types";
import { button, cx } from "@/lib/ui";

/**
 * "Tailor my CV for this job": AI-suggested edits that only rephrase what
 * your CV already says. Accept or reject each one, then copy them or
 * download a clean PDF. Saved per job like the insights.
 */
export default function TailorCv({ jobId, jobLabel }: { jobId: number; jobLabel: string }) {
    const [saved, setSaved] = useState<SavedTailoring | null>(null);
    const [hasCv, setHasCv] = useState(true);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [choices, setChoices] = useState<Choices>({ summary: true, edits: {} });
    const [copied, setCopied] = useState(false);

    useEffect(() => {
        let cancelled = false;
        api.get<{ saved: SavedTailoring | null; hasCv: boolean }>(`/api/ai/tailor-cv?jobId=${jobId}`)
            .then((data) => {
                if (cancelled) return;
                setSaved(data.saved);
                setHasCv(data.hasCv);
            })
            .catch(() => undefined)
            .finally(() => !cancelled && setLoading(false));
        return () => {
            cancelled = true;
        };
    }, [jobId]);

    async function generate(regenerate: boolean) {
        setBusy(true);
        setError("");
        try {
            const data = await api.post<{ saved: SavedTailoring }>("/api/ai/tailor-cv", { jobId, regenerate });
            setSaved(data.saved);
            setChoices({ summary: true, edits: {} });
        } catch (err) {
            setError((err instanceof ApiError && err.message) || "Tailoring didn't work. Try again.");
        } finally {
            setBusy(false);
        }
    }

    const data = saved?.data;
    const acceptedCount = useMemo(
        () => (data ? data.edits.filter((e) => choices.edits[e.id] !== false).length : 0),
        [data, choices],
    );

    const toggleEdit = (id: string) =>
        setChoices((c) => ({ ...c, edits: { ...c.edits, [id]: c.edits[id] === false } }));

    async function copy() {
        if (!data) return;
        await navigator.clipboard.writeText(changesAsText(data, choices, jobLabel));
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
    }

    async function download() {
        if (!data) return;
        const { downloadCvPdf } = await import("@/lib/ai/tailor/pdf");
        const safe = jobLabel.replace(/[^\p{L}\p{N} _-]+/gu, "").trim().slice(0, 60) || "job";
        await downloadCvPdf(applyChoices(data, choices), `CV - ${safe}.pdf`);
    }

    if (loading) {
        return (
            <p role="status" className="flex items-center gap-2 text-sm text-muted">
                <LoaderCircle className="h-4 w-4 animate-spin" /> Loading…
            </p>
        );
    }

    return (
        <div className="space-y-5">
            {/* Intro / action */}
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="max-w-xl text-sm leading-6 text-ink-2">
                    {data
                        ? `Suggestions saved ${new Intl.DateTimeFormat("en", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(saved!.generatedAt))}. They only rephrase what your CV already says.`
                        : "Get your CV's summary and bullet points reworded for this job, using the ad's own terms for experience you really have. Nothing is invented: anything your CV doesn't show is listed as a gap instead."}
                </p>
                <button
                    type="button"
                    onClick={() => generate(Boolean(data))}
                    disabled={busy || !hasCv}
                    className={cx(data ? button.secondary : button.primary, "shrink-0")}
                >
                    {busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : data ? <RefreshCw className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />}
                    {busy ? "Tailoring…" : data ? "Regenerate" : "Tailor my CV"}
                </button>
            </div>

            {!hasCv && <p className="text-sm text-muted">Upload your CV in AI insights above first.</p>}

            {error && (
                <p role="alert" className="rounded-xl border border-rejected-line bg-rejected-soft px-3 py-2 text-sm font-medium text-rejected-ink">
                    {error}
                </p>
            )}

            {data && saved?.outdated && (saved.outdated.cv || saved.outdated.job) && (
                <p role="status" className="rounded-xl border border-interview-line bg-interview-soft px-3 py-2 text-sm text-interview-ink">
                    {saved.outdated.cv ? "You uploaded a new CV" : "You changed this job's details"} since these were made.
                    Regenerate to update them.
                </p>
            )}

            {data && (
                <>
                    {/* Summary */}
                    {data.summary.suggested && (
                        <Suggestion
                            label="Profile summary"
                            original={data.summary.original}
                            suggested={data.summary.suggested}
                            why={data.summary.why}
                            accepted={choices.summary}
                            onToggle={() => setChoices((c) => ({ ...c, summary: !c.summary }))}
                        />
                    )}

                    {/* Bullet edits */}
                    {data.edits.length > 0 && (
                        <div className="space-y-3">
                            <h4 className="text-sm font-bold text-ink">
                                Bullet points{" "}
                                <span className="font-normal text-muted">
                                    {acceptedCount} of {data.edits.length} selected
                                </span>
                            </h4>
                            {data.edits.map((edit) => (
                                <Suggestion
                                    key={edit.id}
                                    original={edit.original}
                                    suggested={edit.suggested}
                                    why={edit.why}
                                    keywords={edit.keywords}
                                    accepted={choices.edits[edit.id] !== false}
                                    onToggle={() => toggleEdit(edit.id)}
                                />
                            ))}
                        </div>
                    )}

                    {data.droppedEdits > 0 && (
                        <p className="text-xs text-muted">
                            {data.droppedEdits} suggestion{data.droppedEdits === 1 ? " was" : "s were"} left out because{" "}
                            {data.droppedEdits === 1 ? "it" : "they"} didn&apos;t match your CV word for word or added facts.
                        </p>
                    )}

                    <div className="grid gap-4 md:grid-cols-2">
                        {data.skillsToLead.length > 0 && (
                            <div className="rounded-2xl border border-line bg-surface p-4">
                                <h4 className="text-sm font-bold text-ink">Skills to list first</h4>
                                <div className="mt-2 flex flex-wrap gap-1.5">
                                    {data.skillsToLead.map((skill) => (
                                        <span key={skill} className="rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-semibold text-accent-ink">
                                            {skill}
                                        </span>
                                    ))}
                                </div>
                            </div>
                        )}
                        {data.gaps.length > 0 && (
                            <div className="rounded-2xl border border-line bg-surface p-4">
                                <h4 className="text-sm font-bold text-ink">Not shown in your CV</h4>
                                <ul className="mt-2 space-y-2">
                                    {data.gaps.map((gap) => (
                                        <li key={gap.requirement} className="text-sm leading-5">
                                            <span className="font-semibold text-ink">{gap.requirement}</span>
                                            <span className="block text-xs text-muted">{gap.advice}</span>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        )}
                    </div>

                    <div className="flex flex-wrap gap-2 border-t border-line pt-4">
                        <button type="button" onClick={download} className={button.primary}>
                            <Download className="h-4 w-4" />
                            Download tailored CV (PDF)
                        </button>
                        <button type="button" onClick={copy} className={button.secondary}>
                            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                            {copied ? "Copied" : "Copy changes"}
                        </button>
                        <p className="flex basis-full items-center gap-1.5 text-xs text-muted">
                            <FileText className="h-3.5 w-3.5" />
                            The PDF uses a clean JobTrack layout. To keep your own design, copy the changes into your CV file.
                        </p>
                    </div>
                </>
            )}
        </div>
    );
}

function Suggestion({
    label,
    original,
    suggested,
    why,
    keywords = [],
    accepted,
    onToggle,
}: {
    label?: string;
    original?: string;
    suggested: string;
    why: string;
    keywords?: string[];
    accepted: boolean;
    onToggle: () => void;
}) {
    return (
        <div className={cx("rounded-2xl border p-4 transition-colors", accepted ? "border-accent-line bg-surface" : "border-line bg-canvas opacity-70")}>
            <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-2">
                    {label && <h4 className="text-sm font-bold text-ink">{label}</h4>}
                    {original && (
                        <>
                            <p className="text-sm leading-6 text-muted line-through decoration-muted/40">{original}</p>
                            <ArrowDown className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
                        </>
                    )}
                    <p className="text-sm font-medium leading-6 text-ink">{suggested}</p>
                    {why && <p className="text-xs leading-5 text-muted">{why}</p>}
                    {keywords.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                            {keywords.map((k) => (
                                <span key={k} className="rounded-full border border-line px-2 py-0.5 text-[11px] text-ink-2">
                                    {k}
                                </span>
                            ))}
                        </div>
                    )}
                </div>
                <button
                    type="button"
                    onClick={onToggle}
                    aria-pressed={accepted}
                    aria-label={accepted ? "Don't use this change" : "Use this change"}
                    className={cx(
                        "flex h-8 shrink-0 items-center gap-1 rounded-full px-3 text-xs font-semibold transition-colors",
                        accepted ? "bg-offer-soft text-offer-ink" : "border border-line text-muted hover:text-ink",
                    )}
                >
                    {accepted ? <Check className="h-3.5 w-3.5" /> : <X className="h-3.5 w-3.5" />}
                    {accepted ? "Using" : "Skipped"}
                </button>
            </div>
        </div>
    );
}
