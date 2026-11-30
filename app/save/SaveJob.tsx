"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BookmarkPlus, Check, ExternalLink, LoaderCircle } from "lucide-react";

import { BrandMark } from "@/app/components/Brand";
import { ApiError, api } from "@/lib/api/client";
import { button, cx, field } from "@/lib/ui";

type Captured = {
    position: string;
    company: string;
    location: string;
    salary: string;
    description: string;
    jobUrl: string;
    source: string;
    /** A job page embedded in the site (Greenhouse, Personio…), read from the server if fields are missing. */
    atsUrl: string;
};

type Existing = { id: number; position: string; company: string; status: string };

const STORAGE_KEY = "jobtrack:capture";
const LIMITS = { position: 200, company: 200, location: 200, salary: 100, description: 20_000, jobUrl: 2000, source: 40, atsUrl: 2000 };

function isWebUrl(value: string) {
    try {
        const url = new URL(value);
        return url.protocol === "https:" || url.protocol === "http:";
    } catch {
        return false;
    }
}

type ImportFields = { position?: string; company?: string; location?: string; salary?: string; description?: string };

/**
 * Fills empty fields from JobTrack's link import (job board APIs and the
 * page's structured data, read on the server). Never overwrites what the
 * button found. Returns which fields were filled.
 */
async function fillMissing(job: Captured): Promise<{ job: Captured; filled: string[] }> {
    const missing = (["position", "company", "location", "description"] as const).filter((key) =>
        key === "description" ? job.description.length < 300 : !job[key],
    );
    if (missing.length === 0) return { job, filled: [] };

    const url = job.atsUrl || job.jobUrl;
    const result = await api
        .post<{ fields: ImportFields }>("/api/jobs/import", { url })
        .catch(() => null);
    if (!result?.fields) return { job, filled: [] };

    const next = { ...job };
    const filled: string[] = [];
    for (const key of ["position", "company", "location", "salary", "description"] as const) {
        const value = result.fields[key]?.trim();
        if (!value) continue;
        const empty = key === "description" ? next.description.length < 300 && value.length > next.description.length : !next[key];
        if (empty) {
            next[key] = value.slice(0, LIMITS[key]);
            filled.push(key);
        }
    }
    return { job: next, filled };
}

/** Data from the page is untrusted: keep only known string fields, trimmed to size. */
function sanitize(input: unknown): Captured | null {
    if (!input || typeof input !== "object") return null;
    const raw = input as Record<string, unknown>;
    const out = {} as Captured;
    for (const key of Object.keys(LIMITS) as Array<keyof Captured>) {
        const value = typeof raw[key] === "string" ? (raw[key] as string) : "";
        out[key] = (key === "description" ? value.trim() : value.replace(/\s+/g, " ").trim()).slice(0, LIMITS[key]);
    }
    if (!isWebUrl(out.jobUrl)) return null;
    if (out.atsUrl && !isWebUrl(out.atsUrl)) out.atsUrl = "";
    return out;
}

function readCapture(): Captured | null {
    try {
        const hash = window.location.hash;
        if (hash.startsWith("#job=")) {
            const data = sanitize(JSON.parse(decodeURIComponent(hash.slice(5))));
            // Keep it across a sign-in, and take it out of the address bar/history.
            if (data) sessionStorage.setItem(STORAGE_KEY, JSON.stringify(data));
            history.replaceState(null, "", window.location.pathname);
            return data;
        }
        const stored = sessionStorage.getItem(STORAGE_KEY);
        return stored ? sanitize(JSON.parse(stored)) : null;
    } catch {
        return null;
    }
}

type Phase = "loading" | "signed-out" | "empty" | "form" | "saved";

const FIELD_NAMES: Record<string, string> = {
    position: "the role",
    company: "the company",
    location: "the location",
    salary: "the salary",
    description: "the description",
};

export default function SaveJob() {
    const [phase, setPhase] = useState<Phase>("loading");
    const [job, setJob] = useState<Captured | null>(null);
    const [existing, setExisting] = useState<Existing | null>(null);
    const [savedId, setSavedId] = useState<number | null>(null);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    const [showDescription, setShowDescription] = useState(false);
    const [autoFilled, setAutoFilled] = useState<string[]>([]);

    useEffect(() => {
        const captured = readCapture();
        let cancelled = false;

        (async () => {
            const session = await fetch("/api/auth/session").then((r) => r.json()).catch(() => null);
            if (cancelled) return;
            setJob(captured);
            if (!session?.user) return setPhase("signed-out");
            if (!captured) return setPhase("empty");

            const [check, completed] = await Promise.all([
                api.get<{ existing: Existing | null }>(`/api/jobs/capture?url=${encodeURIComponent(captured.jobUrl)}`).catch(() => null),
                fillMissing(captured),
            ]);
            if (cancelled) return;
            setJob(completed.job);
            setAutoFilled(completed.filled);
            setExisting(check?.existing ?? null);
            setPhase("form");
        })();

        return () => {
            cancelled = true;
        };
    }, []);

    function update<K extends keyof Captured>(key: K, value: string) {
        setJob((current) => (current ? { ...current, [key]: value } : current));
    }

    async function save(event: React.FormEvent) {
        event.preventDefault();
        if (!job) return;
        setError("");
        setSaving(true);
        try {
            const result = await api.post<{ job: Existing; duplicate: boolean }>("/api/jobs/capture", job);
            sessionStorage.removeItem(STORAGE_KEY);
            if (result.duplicate) {
                setExisting(result.job);
            } else {
                setSavedId(result.job.id);
                setPhase("saved");
            }
        } catch (err) {
            setError((err instanceof ApiError && err.message) || "The job wasn't saved. Try again.");
        } finally {
            setSaving(false);
        }
    }

    return (
        <main className="mx-auto flex min-h-screen max-w-lg flex-col px-5 py-5">
            <header className="flex items-center gap-2.5">
                <BrandMark className="h-7 w-7" />
                <span className="text-[15px] font-extrabold tracking-[-0.02em] text-ink">Save to JobTrack</span>
            </header>

            <div className="flex-1 pt-5">
                {phase === "loading" && (
                    <p role="status" className="flex items-center gap-2 text-sm text-muted">
                        <LoaderCircle className="h-4 w-4 animate-spin" /> Reading the job…
                    </p>
                )}

                {phase === "signed-out" && (
                    <div className="panel jt-pop rounded-3xl p-5">
                        <h1 className="text-xl font-extrabold tracking-[-0.02em] text-ink">Sign in to save this job</h1>
                        <p className="mt-1.5 text-sm leading-6 text-muted">
                            {job ? (
                                <>
                                    <strong className="font-semibold text-ink">{job.position || "This job"}</strong> is
                                    kept here while you sign in.
                                </>
                            ) : (
                                "Then come back to a job page and click the button again."
                            )}
                        </p>
                        <Link href="/login?callbackUrl=/save" className={cx(button.primary, button.large, "mt-5 w-full")}>
                            Sign in
                        </Link>
                    </div>
                )}

                {phase === "empty" && (
                    <div className="panel jt-pop rounded-3xl p-5">
                        <h1 className="text-xl font-extrabold tracking-[-0.02em] text-ink">Nothing to save yet</h1>
                        <p className="mt-1.5 text-sm leading-6 text-muted">
                            Open a job ad on StepStone, Indeed, LinkedIn or a company site and click{" "}
                            <strong className="font-semibold text-ink">Save to JobTrack</strong> in your bookmarks bar.
                        </p>
                        <Link href="/settings#browser-button" className={cx(button.secondary, "mt-5")}>
                            Set up the button
                        </Link>
                    </div>
                )}

                {phase === "saved" && job && (
                    <div className="panel jt-pop rounded-3xl p-5">
                        <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-offer-soft text-offer-ink">
                            <Check className="h-5 w-5" aria-hidden="true" />
                        </span>
                        <h1 className="mt-4 text-xl font-extrabold tracking-[-0.02em] text-ink">Saved to your Wishlist</h1>
                        <p className="mt-1.5 text-sm leading-6 text-muted">
                            {job.position} at {job.company}
                            {job.description ? ". The ad text is saved too, so AI insights can read it." : "."}
                        </p>
                        <div className="mt-5 flex gap-2">
                            <a href={`/jobs/${savedId}`} target="_blank" rel="noopener" className={button.primary}>
                                Open in JobTrack
                                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                            </a>
                            <button type="button" onClick={() => window.close()} className={button.secondary}>
                                Close
                            </button>
                        </div>
                    </div>
                )}

                {phase === "form" && job && (
                    <form onSubmit={save} className="jt-enter space-y-4">
                        {existing && (
                            <div role="status" className="rounded-2xl border border-applied-line bg-applied-soft px-4 py-3 text-sm text-applied-ink">
                                Already on your board as <strong className="font-semibold">{existing.status}</strong>.{" "}
                                <a href={`/jobs/${existing.id}`} target="_blank" rel="noopener" className="font-semibold underline underline-offset-2">
                                    Open it
                                </a>
                            </div>
                        )}

                        <p className="text-xs text-muted">
                            From <span className="font-semibold text-ink-2">{job.source || "this page"}</span>. Check the
                            details, then save.
                            {autoFilled.length > 0 && (
                                <>
                                    {" "}
                                    <span className="text-offer-ink">
                                        Filled in {new Intl.ListFormat("en", { type: "conjunction" }).format(autoFilled.map((key) => FIELD_NAMES[key] ?? key))} from the job page.
                                    </span>
                                </>
                            )}
                        </p>

                        <Field id="position" label="Role" value={job.position} max={200} onChange={(v) => update("position", v)} />
                        <Field id="company" label="Company" value={job.company} max={200} onChange={(v) => update("company", v)} />
                        <div className="grid grid-cols-2 gap-3">
                            <Field
                                id="location"
                                label="Location"
                                value={job.location}
                                max={200}
                                placeholder={job.location ? undefined : "e.g. Berlin or Remote"}
                                onChange={(v) => update("location", v)}
                            />
                            <Field id="salary" label="Salary" value={job.salary} max={100} optional onChange={(v) => update("salary", v)} />
                        </div>

                        <div className="rounded-2xl border border-[var(--glass-line)] bg-[var(--glass)] px-3.5 py-3">
                            <div className="flex items-center justify-between gap-3">
                                <p className="text-sm font-medium text-ink">
                                    Job description{" "}
                                    <span className="font-normal text-muted">
                                        {job.description ? `${job.description.length.toLocaleString()} characters` : "not found"}
                                    </span>
                                </p>
                                {job.description && (
                                    <button type="button" onClick={() => setShowDescription((v) => !v)} className="text-xs font-semibold text-accent">
                                        {showDescription ? "Hide" : "Show"}
                                    </button>
                                )}
                            </div>
                            {showDescription && (
                                <textarea
                                    value={job.description}
                                    onChange={(e) => update("description", e.target.value)}
                                    rows={8}
                                    maxLength={20_000}
                                    aria-label="Job description"
                                    className={cx(field.textarea, "mt-2 text-xs")}
                                />
                            )}
                            {!job.description && (
                                <p className="mt-1 text-xs text-muted">
                                    Not found on this page. Select the ad text on the job page and click the button again,
                                    or paste it here:
                                </p>
                            )}
                            {!job.description && !showDescription && (
                                <button type="button" onClick={() => setShowDescription(true)} className="mt-1 text-xs font-semibold text-accent">
                                    Paste the description
                                </button>
                            )}
                        </div>

                        <p className="truncate text-xs text-muted" title={job.jobUrl}>
                            Link: {job.jobUrl}
                        </p>

                        {error && (
                            <p role="alert" className="rounded-xl border border-rejected-line bg-rejected-soft px-3 py-2 text-sm font-medium text-rejected-ink">
                                {error}
                            </p>
                        )}

                        <div className="flex gap-2 pt-1">
                            <button type="submit" disabled={saving || Boolean(existing)} className={cx(button.primary, button.large, "flex-1")}>
                                {saving ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <BookmarkPlus className="h-4 w-4" />}
                                {saving ? "Saving…" : existing ? "Already saved" : "Save to Wishlist"}
                            </button>
                            <button type="button" onClick={() => window.close()} className={cx(button.secondary, button.large)}>
                                Cancel
                            </button>
                        </div>
                    </form>
                )}
            </div>
        </main>
    );
}

function Field({
    id,
    label,
    value,
    max,
    optional = false,
    placeholder,
    onChange,
}: {
    id: string;
    label: string;
    value: string;
    max: number;
    optional?: boolean;
    placeholder?: string;
    onChange: (value: string) => void;
}) {
    return (
        <div>
            <label htmlFor={id} className={field.label}>
                {label} {optional && <span className="font-normal text-muted">(optional)</span>}
            </label>
            <input
                id={id}
                value={value}
                onChange={(e) => onChange(e.target.value)}
                required={!optional}
                maxLength={max}
                placeholder={placeholder}
                className={field.input}
            />
        </div>
    );
}
