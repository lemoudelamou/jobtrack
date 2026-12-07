"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
    AlertTriangle,
    Check,
    ClipboardPaste,
    Link2,
    ListChecks,
    LoaderCircle,
    NotebookPen,
    Pencil,
    RefreshCw,
    Sparkles,
    Zap,
} from "lucide-react";

import { api, ApiError } from "@/lib/api/client";
import { FACT_LABELS, type JobAdNotes as Notes, type SavedAdNotes } from "@/lib/ai/job-notes/types";
import type { QuickNotes } from "@/lib/job-notes/rules";
import { button, cx, field } from "@/lib/ui";

/**
 * "Key points from the ad". Two versions:
 *   - quick notes, made by rules from the ad text: instant, free, no AI,
 *     always shown;
 *   - AI notes ("Improve with AI"): cleaner, in English, saved per job.
 * Without ad text, the user can paste it or read it from the job's link.
 */
type NotesResponse = { quick: QuickNotes | null; saved: SavedAdNotes | null; hasAd: boolean; hasLink: boolean };

export default function JobAdNotes({ jobId }: { jobId: number }) {
    const router = useRouter();
    const [quick, setQuick] = useState<QuickNotes | null>(null);
    const [saved, setSaved] = useState<SavedAdNotes | null>(null);
    const [view, setView] = useState<"quick" | "ai">("quick");
    const [hasAd, setHasAd] = useState(false);
    const [hasLink, setHasLink] = useState(false);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState<"" | "ai" | "link" | "paste" | "add">("");
    const [error, setError] = useState("");
    const [editing, setEditing] = useState(false);
    const [pasted, setPasted] = useState("");
    const [added, setAdded] = useState(false);

    const fetchNotes = useCallback(
        () => api.get<NotesResponse>(`/api/ai/job-notes?jobId=${jobId}`),
        [jobId],
    );

    function apply(data: NotesResponse) {
        setQuick(data.quick);
        setSaved(data.saved);
        setHasAd(data.hasAd);
        setHasLink(data.hasLink);
        setView(data.saved && !data.saved.outdated ? "ai" : "quick");
    }

    useEffect(() => {
        let cancelled = false;
        fetchNotes()
            .then((data) => {
                if (!cancelled) apply(data);
            })
            .catch(() => undefined)
            .finally(() => !cancelled && setLoading(false));
        return () => {
            cancelled = true;
        };
    }, [fetchNotes]);

    async function improveWithAi(regenerate: boolean) {
        setBusy("ai");
        setError("");
        try {
            const data = await api.post<{ saved: SavedAdNotes }>("/api/ai/job-notes", { jobId, regenerate });
            setSaved(data.saved);
            setView("ai");
            setAdded(false);
        } catch (err) {
            setError((err instanceof ApiError && err.message) || "The AI notes didn't work. Try again.");
        } finally {
            setBusy("");
        }
    }

    async function setAd(body: { text?: string; fromLink?: boolean }, kind: "link" | "paste") {
        setBusy(kind);
        setError("");
        try {
            await api.put("/api/ai/job-notes", { jobId, ...body });
            apply(await fetchNotes());
            setView("quick");
            setEditing(false);
            setPasted("");
            setAdded(false);
        } catch (err) {
            setError((err instanceof ApiError && err.message) || "That didn't work. Try again.");
        } finally {
            setBusy("");
        }
    }

    async function addToNotes() {
        setBusy("add");
        setError("");
        try {
            await api.patch("/api/ai/job-notes", { jobId, version: view });
            setAdded(true);
            router.refresh();
        } catch (err) {
            setError((err instanceof ApiError && err.message) || "Adding to your notes didn't work.");
        } finally {
            setBusy("");
        }
    }

    if (loading) {
        return (
            <p role="status" className="flex items-center gap-2 text-sm text-muted">
                <LoaderCircle className="h-4 w-4 animate-spin" /> Loading…
            </p>
        );
    }

    const showing = view === "ai" && saved ? saved.data : quick;
    const showAdForm = editing || !hasAd;

    return (
        <div className="space-y-5">
            {error && (
                <p role="alert" className="rounded-xl border border-rejected-line bg-rejected-soft px-3 py-2 text-sm font-medium text-rejected-ink">
                    {error}
                </p>
            )}

            {showAdForm && (
                <AdForm
                    hasLink={hasLink}
                    editing={editing}
                    pasted={pasted}
                    setPasted={setPasted}
                    busy={busy}
                    onPaste={() => setAd({ text: pasted }, "paste")}
                    onLink={() => setAd({ fromLink: true }, "link")}
                    onCancel={editing ? () => setEditing(false) : undefined}
                />
            )}

            {showing && !editing && (
                <>
                    {/* Version switch, once there's an AI version */}
                    {saved && quick && (
                        <div role="tablist" aria-label="Notes version" className="inline-flex rounded-xl border border-line bg-canvas p-1">
                            {(["quick", "ai"] as const).map((v) => (
                                <button
                                    key={v}
                                    type="button"
                                    role="tab"
                                    aria-selected={view === v}
                                    onClick={() => {
                                        setView(v);
                                        setAdded(false);
                                    }}
                                    className={cx(
                                        "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors",
                                        view === v ? "bg-surface-2 text-ink shadow-sm" : "text-muted hover:text-ink",
                                    )}
                                >
                                    {v === "ai" ? <Sparkles className="h-3.5 w-3.5" /> : <Zap className="h-3.5 w-3.5" />}
                                    {v === "ai" ? "AI notes" : "Quick notes"}
                                </button>
                            ))}
                        </div>
                    )}

                    {view === "ai" && saved?.outdated && (
                        <p role="status" className="rounded-xl border border-interview-line bg-interview-soft px-3 py-2 text-sm text-interview-ink">
                            The ad text changed since the AI notes were made. Regenerate to update them.
                        </p>
                    )}

                    {view === "quick" && quick && !quick.structured && (
                        <p role="status" className="rounded-xl border border-line bg-canvas px-3 py-2 text-sm text-ink-2">
                            This ad has no clear sections, so the quick notes are thin. “Improve with AI” makes a fuller version.
                        </p>
                    )}

                    <NotesView data={showing} />

                    <div className="flex flex-col gap-3 border-t border-line pt-4">
                        <p className="text-xs leading-5 text-muted">
                            {view === "ai" && saved
                                ? `Written by AI from the ad text${saved.data.adLanguage ? ` (${saved.data.adLanguage})` : ""} on ${new Intl.DateTimeFormat("en", { day: "numeric", month: "short" }).format(new Date(saved.generatedAt))}. Check the original before you rely on a detail.`
                                : "Taken straight from the ad text, without AI."}
                        </p>
                        <div className="-ml-1 flex flex-wrap gap-2">
                            {view === "quick" && (
                                <button type="button" onClick={() => (saved && !saved.outdated ? setView("ai") : improveWithAi(Boolean(saved)))} disabled={Boolean(busy)} className={button.secondary}>
                                    {busy === "ai" ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                                    {busy === "ai" ? "Writing AI notes…" : "Improve with AI"}
                                </button>
                            )}
                            <button type="button" onClick={addToNotes} disabled={Boolean(busy) || added} className={view === "ai" ? button.secondary : button.ghost}>
                                {busy === "add" ? <LoaderCircle className="h-4 w-4 animate-spin" /> : added ? <Check className="h-4 w-4" /> : <NotebookPen className="h-4 w-4" />}
                                {added ? "Added to notes" : "Add to my notes"}
                            </button>
                            <button type="button" onClick={() => setEditing(true)} disabled={Boolean(busy)} className={button.ghost}>
                                <Pencil className="h-4 w-4" /> Change ad text
                            </button>
                            {view === "ai" && (
                                <button type="button" onClick={() => improveWithAi(true)} disabled={Boolean(busy)} className={button.ghost}>
                                    {busy === "ai" ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                                    Regenerate
                                </button>
                            )}
                        </div>
                    </div>
                </>
            )}
        </div>
    );
}

/* ------------------------------------------------------------------ */

function AdForm({
    hasLink,
    editing,
    pasted,
    setPasted,
    busy,
    onPaste,
    onLink,
    onCancel,
}: {
    hasLink: boolean;
    editing: boolean;
    pasted: string;
    setPasted: (v: string) => void;
    busy: string;
    onPaste: () => void;
    onLink: () => void;
    onCancel?: () => void;
}) {
    return (
        <div className="rounded-2xl border border-dashed border-line bg-canvas p-5">
            <p className="text-sm font-semibold text-ink-2">
                {editing ? "Replace the ad text" : "No ad text saved for this job yet"}
            </p>
            <p className="mt-1 text-xs leading-5 text-muted">
                {hasLink
                    ? "Read it from the job's link, or open the listing, copy the whole ad and paste it here."
                    : "Open the listing, copy the whole ad and paste it here."}{" "}
                Jobs saved with “Save to JobTrack” get it automatically.
            </p>

            <label htmlFor="ad-text" className="sr-only">
                Job ad text
            </label>
            <textarea
                id="ad-text"
                value={pasted}
                onChange={(e) => setPasted(e.target.value)}
                rows={6}
                placeholder="Paste the job ad here…"
                className={cx(field.textarea, "mt-4 min-h-32 resize-y")}
            />

            <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                    type="button"
                    onClick={onPaste}
                    disabled={Boolean(busy) || pasted.trim().length < 200}
                    className={button.primary}
                >
                    {busy === "paste" ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <ClipboardPaste className="h-4 w-4" />}
                    Make notes
                </button>
                {hasLink && (
                    <button type="button" onClick={onLink} disabled={Boolean(busy)} className={button.secondary}>
                        {busy === "link" ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Link2 className="h-4 w-4" />}
                        Get it from the link
                    </button>
                )}
                {onCancel && (
                    <button type="button" onClick={onCancel} disabled={Boolean(busy)} className={button.ghost}>
                        Cancel
                    </button>
                )}
                {pasted.trim().length > 0 && pasted.trim().length < 200 && (
                    <span className="text-xs text-muted">That looks too short for a whole ad.</span>
                )}
            </div>
        </div>
    );
}

function NotesView({ data }: { data: Notes }) {
    const facts = (Object.keys(FACT_LABELS) as Array<keyof Notes["facts"]>).filter((k) => data.facts[k]);
    const lists: Array<[string, string[]]> = [
        ["What you'd do", data.responsibilities],
        ["Must have", data.mustHave],
        ["Nice to have", data.niceToHave],
        ["Benefits", data.benefits],
        ["How to apply", data.howToApply],
    ];

    return (
        <div className="space-y-5">
            {data.summary && <p className="text-sm leading-7 text-ink-2">{data.summary}</p>}

            {facts.length > 0 && (
                <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {facts.map((k) => (
                        <div key={k} className="rounded-xl border border-line bg-canvas px-3 py-2.5">
                            <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">{FACT_LABELS[k]}</dt>
                            <dd className="mt-0.5 text-sm font-medium leading-5 text-ink">{data.facts[k]}</dd>
                        </div>
                    ))}
                </dl>
            )}

            {(data.techStack.length > 0 || data.languages.length > 0) && (
                <div className="space-y-3">
                    {data.techStack.length > 0 && <Chips label="Tech" items={data.techStack} />}
                    {data.languages.length > 0 && <Chips label="Languages" items={data.languages} />}
                </div>
            )}

            <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
                {lists
                    .filter(([, items]) => items.length)
                    .map(([title, items]) => (
                        <section key={title}>
                            <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.1em] text-ink">
                                <ListChecks className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                                {title}
                            </h4>
                            <ul className="mt-2 space-y-1.5">
                                {items.map((item) => (
                                    <li key={item} className="flex gap-2 text-sm leading-6 text-ink-2">
                                        <span aria-hidden="true" className="mt-2.5 h-1 w-1 shrink-0 rounded-full bg-muted" />
                                        {item}
                                    </li>
                                ))}
                            </ul>
                        </section>
                    ))}
            </div>

            {data.worthNoting.length > 0 && (
                <div className="rounded-xl border border-interview-line bg-interview-soft px-4 py-3">
                    <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.1em] text-interview-ink">
                        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" /> Worth noting
                    </h4>
                    <ul className="mt-1.5 space-y-1 text-sm leading-6 text-interview-ink">
                        {data.worthNoting.map((item) => (
                            <li key={item}>{item}</li>
                        ))}
                    </ul>
                </div>
            )}
        </div>
    );
}

function Chips({ label, items }: { label: string; items: string[] }) {
    return (
        <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs font-bold uppercase tracking-[0.1em] text-ink">{label}</span>
            {items.map((item) => (
                <span key={item} className="rounded-full border border-accent-line bg-accent-soft px-2.5 py-0.5 text-xs font-medium text-accent">
                    {item}
                </span>
            ))}
        </div>
    );
}
