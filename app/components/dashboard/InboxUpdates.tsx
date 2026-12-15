"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
    CalendarCheck,
    CircleCheck,
    CircleX,
    Inbox,
    LoaderCircle,
    Mail,
    PartyPopper,
    RefreshCw,
    Send,
} from "lucide-react";

import { api, ApiError } from "@/lib/api/client";
import type { Suggestion } from "@/lib/inbox/store";
import { button, cx, field } from "@/lib/ui";

/*
 * "Inbox updates": company replies found in the connected mailboxes, each
 * as a suggested status change the user confirms or dismisses. Nothing on
 * the board changes without a click.
 */

type Account = { id: number; provider: "gmail" | "outlook"; email: string; inboxSyncAt: string | null; inboxError: string | null };
type JobOption = { id: number; company: string; position: string; status: string };
type InboxState = {
    accounts: Account[];
    available: { gmail: boolean; outlook: boolean };
    suggestions: Suggestion[];
    jobs: JobOption[];
    result?: { checked: number; found: number; errors: Array<{ email: string; message: string }>; skipped?: boolean };
};

const KIND = {
    applied: { label: "Application confirmed", to: "Applied", icon: Send, tone: "text-applied bg-applied-soft border-applied-line" },
    interview: { label: "Interview invitation", to: "Interview", icon: CalendarCheck, tone: "text-interview bg-interview-soft border-interview-line" },
    rejected: { label: "Rejection", to: "Rejected", icon: CircleX, tone: "text-rejected bg-rejected-soft border-rejected-line" },
    offer: { label: "Offer", to: "Offer", icon: PartyPopper, tone: "text-offer bg-offer-soft border-offer-line" },
} as const;

function ago(iso: string | null) {
    if (!iso) return "not yet";
    const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
    if (minutes < 1) return "just now";
    if (minutes < 60) return `${minutes} min ago`;
    const hours = Math.round(minutes / 60);
    if (hours < 24) return `${hours} h ago`;
    return new Intl.DateTimeFormat("en", { day: "numeric", month: "short" }).format(new Date(iso));
}

const day = (iso: string) => new Intl.DateTimeFormat("en", { day: "numeric", month: "short" }).format(new Date(iso));

export default function InboxUpdates({ onBoardChanged }: { onBoardChanged: () => void }) {
    const [data, setData] = useState<InboxState | null>(null);
    const [checking, setChecking] = useState(false);
    const [message, setMessage] = useState("");

    useEffect(() => {
        let cancelled = false;
        const connected = new URLSearchParams(window.location.search);
        const justConnected = connected.get("gmail") === "connected" || connected.get("outlook") === "connected";

        api.get<InboxState>("/api/inbox")
            .then(async (first) => {
                if (cancelled) return;
                setData(first);
                if (!first.accounts.length) return;
                // Check in the background; the server skips it if it ran in the last 30 minutes.
                setChecking(true);
                const next = await api.post<InboxState>("/api/inbox", { auto: !justConnected });
                if (cancelled) return;
                setData(next);
                if (next.result?.errors.length) setMessage(next.result.errors.map((e) => `${e.email}: ${e.message}`).join(" "));
            })
            .catch(() => undefined)
            .finally(() => !cancelled && setChecking(false));
        return () => {
            cancelled = true;
        };
    }, []);

    async function checkNow() {
        setChecking(true);
        setMessage("");
        try {
            const next = await api.post<InboxState>("/api/inbox", {});
            setData(next);
            const r = next.result;
            if (r?.errors.length) setMessage(r.errors.map((e) => `${e.email}: ${e.message}`).join(" "));
            else if (r && r.found === 0) setMessage("No new replies from companies.");
        } catch (err) {
            setMessage((err instanceof ApiError && err.message) || "Checking your inbox didn't work.");
        } finally {
            setChecking(false);
        }
    }

    function handled(id: number, changedBoard: boolean) {
        setData((d) => (d ? { ...d, suggestions: d.suggestions.filter((s) => s.id !== id) } : d));
        if (changedBoard) onBoardChanged();
    }

    if (!data) return null;

    const connected = data.accounts.length > 0;
    const lastCheck = data.accounts
        .map((a) => a.inboxSyncAt)
        .filter(Boolean)
        .sort()
        .pop() ?? null;

    return (
        <section aria-labelledby="inbox-updates-heading" className="panel p-4 sm:p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3 sm:items-center">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
                        <Inbox className="h-5 w-5" />
                    </span>
                    <div>
                        <h2 id="inbox-updates-heading" className="flex items-center gap-2 text-sm font-semibold text-ink">
                            {connected || data.suggestions.length ? "Inbox updates" : "Keep your board up to date from your inbox"}
                            {data.suggestions.length > 0 && (
                                <span className="rounded-full bg-accent px-2 py-0.5 text-[11px] font-bold text-on-accent">{data.suggestions.length}</span>
                            )}
                        </h2>
                        {connected ? (
                            <p className="mt-0.5 text-xs text-muted">
                                {checking ? "Checking your mailboxes…" : `Checked ${ago(lastCheck)}`} ·{" "}
                                <Link href="/settings#connected-apps" className="underline-offset-2 hover:underline">
                                    {data.accounts.length} {data.accounts.length === 1 ? "mailbox" : "mailboxes"}
                                </Link>
                            </p>
                        ) : (
                            <p className="mt-0.5 max-w-xl text-xs leading-5 text-muted">
                                Connect the mailboxes you apply from. JobTrack spots confirmations, interview invitations, rejections and
                                offers and suggests the change. You confirm each one.
                            </p>
                        )}
                    </div>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2 self-start sm:self-auto">
                    {connected ? (
                        <button type="button" onClick={checkNow} disabled={checking} className={button.ghost}>
                            {checking ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                            Check now
                        </button>
                    ) : (
                        <>
                            {data.available.gmail && (
                                <a href="/api/gmail/connect?from=dashboard" className={button.secondary}>
                                    <Mail className="h-4 w-4" /> Connect Gmail
                                </a>
                            )}
                            {data.available.outlook && (
                                <a href="/api/outlook/connect?from=dashboard" className={button.secondary}>
                                    <Mail className="h-4 w-4" /> Connect Outlook
                                </a>
                            )}
                        </>
                    )}
                </div>
            </div>

            {message && <p role="status" className="mt-3 text-xs leading-5 text-muted">{message}</p>}

            {data.suggestions.length > 0 && (
                <ul className="mt-4 space-y-3">
                    {data.suggestions.map((s) => (
                        <SuggestionCard key={s.id} suggestion={s} jobs={data.jobs} onHandled={handled} />
                    ))}
                </ul>
            )}
        </section>
    );
}

function SuggestionCard({
    suggestion: s,
    jobs,
    onHandled,
}: {
    suggestion: Suggestion;
    jobs: JobOption[];
    onHandled: (id: number, changedBoard: boolean) => void;
}) {
    const meta = KIND[s.kind];
    const Icon = meta.icon;
    const [jobId, setJobId] = useState<number | "">(s.jobId ?? "");
    const [date, setDate] = useState(s.interviewDate ?? "");
    const [time, setTime] = useState(s.interviewTime ?? "");
    const [busy, setBusy] = useState<"" | "accept" | "dismiss">("");
    const [error, setError] = useState("");
    // Not on the board: add it (default) or pick an existing application.
    const [mode, setMode] = useState<"new" | "pick">(s.job ? "pick" : "new");
    const [company, setCompany] = useState(s.companyGuess);
    const [position, setPosition] = useState(s.positionGuess);

    const job = jobs.find((j) => j.id === jobId) ?? null;
    const needsPick = !s.job || s.unsure;
    const adding = !s.job && mode === "new";
    const sender = s.fromName || s.fromAddress;
    const ready = adding ? company.trim() && position.trim() : Boolean(jobId);

    async function act(action: "accept" | "dismiss") {
        setBusy(action);
        setError("");
        try {
            await api.patch(`/api/inbox/${s.id}`, {
                action,
                ...(action === "accept"
                    ? {
                          ...(adding ? { newJob: { company, position } } : { jobId: jobId || undefined }),
                          interviewDate: s.kind === "interview" ? date : undefined,
                          interviewTime: s.kind === "interview" ? time : undefined,
                      }
                    : {}),
            });
            onHandled(s.id, action === "accept");
        } catch (err) {
            setError((err instanceof ApiError && err.message) || "That didn't work. Try again.");
            setBusy("");
        }
    }

    return (
        <li className="rounded-2xl border border-line bg-canvas p-4">
            <div className="flex items-start gap-3">
                <span className={cx("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border", meta.tone)}>
                    <Icon className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-ink">
                        {meta.label}
                        {job ? <> · {job.company}</> : s.companyGuess ? <> · {s.companyGuess}</> : sender ? <span className="font-normal text-ink-2"> from {sender}</span> : null}
                    </p>
                    <p className="mt-0.5 text-sm text-ink-2">
                        {job ? (
                            <>
                                Move <span className="font-medium text-ink">{job.position}</span> from {job.status} to{" "}
                                <span className="font-semibold text-ink">{meta.to}</span>
                                {s.kind === "applied" && <> (applied {day(s.receivedAt)})</>}
                            </>
                        ) : adding ? (
                            <>Not on your board yet. Add it as <span className="font-semibold text-ink">{meta.to}</span>?</>
                        ) : (
                            <>Which application is this about?</>
                        )}
                    </p>

                    {s.snippet && (
                        <blockquote className="mt-2 border-l-2 border-line pl-3 text-xs italic leading-5 text-muted">“{s.snippet}”</blockquote>
                    )}
                    <p className="mt-2 text-[11px] text-faint">
                        {s.fromAddress} · {day(s.receivedAt)} · in {s.accountEmail}
                        {s.subject ? <> · “{s.subject.slice(0, 80)}”</> : null}
                    </p>

                    {!s.job && (
                        <div role="tablist" aria-label="Application" className="mt-3 inline-flex rounded-lg border border-line p-0.5 text-xs">
                            {(["new", "pick"] as const).map((m) => (
                                <button
                                    key={m}
                                    type="button"
                                    role="tab"
                                    aria-selected={mode === m}
                                    onClick={() => setMode(m)}
                                    className={cx("rounded-md px-2.5 py-1 font-semibold", mode === m ? "bg-surface-2 text-ink" : "text-muted hover:text-ink")}
                                >
                                    {m === "new" ? "Add to board" : "It's on my board"}
                                </button>
                            ))}
                        </div>
                    )}

                    {(needsPick || s.kind === "interview") && (
                        <div className="mt-3 flex flex-wrap items-end gap-2">
                            {adding && (
                                <>
                                    <label className="min-w-0 flex-1 basis-40">
                                        <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">Company</span>
                                        <input value={company} onChange={(e) => setCompany(e.target.value)} className={cx(field.input, "h-9")} />
                                    </label>
                                    <label className="min-w-0 flex-[2] basis-56">
                                        <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">Job title</span>
                                        <input value={position} onChange={(e) => setPosition(e.target.value)} placeholder="e.g. Software Developer" className={cx(field.input, "h-9")} />
                                    </label>
                                </>
                            )}
                            {needsPick && !adding && (
                                <label className="min-w-0 flex-1 basis-56">
                                    <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
                                        {s.unsure ? "Check the application" : "Application"}
                                    </span>
                                    <select
                                        value={jobId}
                                        onChange={(e) => setJobId(e.target.value ? Number(e.target.value) : "")}
                                        className={cx(field.input, "h-9")}
                                    >
                                        <option value="">Choose…</option>
                                        {jobs.map((j) => (
                                            <option key={j.id} value={j.id}>
                                                {j.company} · {j.position}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                            )}
                            {s.kind === "interview" && (
                                <>
                                    <label>
                                        <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">Interview date</span>
                                        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={cx(field.input, "h-9 w-40")} />
                                    </label>
                                    <label>
                                        <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">Time</span>
                                        <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className={cx(field.input, "h-9 w-28")} />
                                    </label>
                                    {s.interviewType && <span className="pb-2 text-xs text-muted">{s.interviewType}</span>}
                                </>
                            )}
                        </div>
                    )}

                    {error && <p role="alert" className="mt-2 text-xs font-medium text-rejected-ink">{error}</p>}

                    <div className="mt-3 flex flex-wrap gap-2">
                        <button type="button" onClick={() => act("accept")} disabled={Boolean(busy) || !ready} className={button.primary}>
                            {busy === "accept" ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <CircleCheck className="h-4 w-4" />}
                            {adding ? `Add as ${meta.to}` : s.kind === "interview" && date ? "Move & add to calendar" : `Move to ${meta.to}`}
                        </button>
                        <button type="button" onClick={() => act("dismiss")} disabled={Boolean(busy)} className={button.ghost}>
                            {busy === "dismiss" ? <LoaderCircle className="h-4 w-4 animate-spin" /> : null}
                            Dismiss
                        </button>
                    </div>
                </div>
            </div>
        </li>
    );
}
