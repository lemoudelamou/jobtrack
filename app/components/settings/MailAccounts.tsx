"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { LoaderCircle, Mail, Plus, RefreshCw, Unplug } from "lucide-react";

import { api, ApiError } from "@/lib/api/client";
import { button, cx } from "@/lib/ui";

export type MailAccountInfo = {
    id: number;
    provider: "gmail" | "outlook";
    email: string;
    lastChecked: string | null;
    error: string | null;
};

const LABEL = { gmail: "Gmail", outlook: "Outlook" } as const;

/** Settings → Connected apps: every connected mailbox, plus connect buttons. */
export default function MailAccounts({
    accounts,
    available,
}: {
    accounts: MailAccountInfo[];
    available: { gmail: boolean; outlook: boolean };
}) {
    const router = useRouter();
    const [busy, setBusy] = useState<number | null>(null);
    const [error, setError] = useState("");
    const [checking, setChecking] = useState(false);
    const [result, setResult] = useState<{ checked: number; found: number } | null>(null);

    type CheckResponse = { result?: { checked: number; found: number; errors: Array<{ email: string; message: string }> } };

    function report(data: CheckResponse) {
        const r = data.result;
        if (r?.errors.length) setError(r.errors.map((e) => `${e.email}: ${e.message}`).join(" "));
        if (r) setResult({ checked: r.checked, found: r.found });
        router.refresh();
    }

    async function checkNow() {
        setChecking(true);
        setError("");
        setResult(null);
        try {
            report(await api.post<CheckResponse>("/api/inbox", {}));
        } catch (err) {
            setError((err instanceof ApiError && err.message) || "Reading your mailboxes didn't work. Try again.");
        } finally {
            setChecking(false);
        }
    }

    // Just connected a mailbox: read it right away instead of waiting for the dashboard.
    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        if (params.get("gmail") !== "connected" && params.get("outlook") !== "connected") return;
        let cancelled = false;
        const timer = window.setTimeout(() => {
            if (cancelled) return;
            setChecking(true);
            api.post<CheckResponse>("/api/inbox", {})
                .then((data) => !cancelled && report(data))
                .catch(() => undefined)
                .finally(() => !cancelled && setChecking(false));
        }, 0);
        return () => {
            cancelled = true;
            window.clearTimeout(timer);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    async function disconnect(id: number) {
        setBusy(id);
        setError("");
        try {
            await api.delete(`/api/mail/accounts/${id}`);
            router.refresh();
        } catch (err) {
            setError((err instanceof ApiError && err.message) || "Disconnecting didn't work. Try again.");
        } finally {
            setBusy(null);
        }
    }

    return (
        <div className="space-y-4">
            {accounts.length > 0 ? (
                <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line">
                    {accounts.map((a) => (
                        <li key={a.id} className="flex flex-col gap-2 bg-canvas px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                            <div className="min-w-0">
                                <p className="flex items-center gap-2 text-sm font-medium text-ink">
                                    <span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] text-muted">
                                        {LABEL[a.provider]}
                                    </span>
                                    <span className="truncate">{a.email}</span>
                                </p>
                                <p className={cx("mt-0.5 text-xs", a.error ? "text-rejected-ink" : "text-muted")}>
                                    {a.error ??
                                        (a.lastChecked
                                            ? `Last read ${new Intl.DateTimeFormat("en", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(a.lastChecked))}`
                                            : checking
                                              ? "Reading…"
                                              : "Not read yet")}
                                </p>
                            </div>
                            <button type="button" onClick={() => disconnect(a.id)} disabled={busy !== null} className={cx(button.ghost, "self-start sm:self-auto")}>
                                {busy === a.id ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Unplug className="h-4 w-4" />}
                                Disconnect
                            </button>
                        </li>
                    ))}
                </ul>
            ) : (
                <p className="text-sm text-muted">No mailbox connected yet.</p>
            )}

            {error && <p role="alert" className="text-sm font-medium text-rejected-ink">{error}</p>}

            {checking && (
                <p role="status" className="flex items-center gap-2 text-sm text-muted">
                    <LoaderCircle className="h-4 w-4 animate-spin" /> Reading your mailboxes…
                </p>
            )}
            {result && !checking && (
                <p role="status" className="text-sm text-ink-2">
                    Read {result.checked} {result.checked === 1 ? "email" : "emails"} about applications.{" "}
                    {result.found > 0 ? (
                        <>
                            {result.found} {result.found === 1 ? "update" : "updates"} to confirm on your{" "}
                            <Link href="/dashboard" className="font-semibold text-accent underline-offset-2 hover:underline">
                                dashboard
                            </Link>
                            .
                        </>
                    ) : (
                        "No new replies from companies."
                    )}
                </p>
            )}

            <div className="flex flex-wrap gap-2">
                {accounts.length > 0 && (
                    <button type="button" onClick={checkNow} disabled={checking} className={button.secondary}>
                        {checking ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                        Check now
                    </button>
                )}
                {available.gmail && (
                    <a href="/api/gmail/connect?from=settings" className={button.secondary}>
                        {accounts.some((a) => a.provider === "gmail") ? <Plus className="h-4 w-4" /> : <Mail className="h-4 w-4" />}
                        {accounts.some((a) => a.provider === "gmail") ? "Add another Gmail" : "Connect Gmail"}
                    </a>
                )}
                {available.outlook ? (
                    <a href="/api/outlook/connect?from=settings" className={button.secondary}>
                        {accounts.some((a) => a.provider === "outlook") ? <Plus className="h-4 w-4" /> : <Mail className="h-4 w-4" />}
                        {accounts.some((a) => a.provider === "outlook") ? "Add another Outlook" : "Connect Outlook"}
                    </a>
                ) : (
                    <p className="self-center text-xs text-muted">Outlook can be connected once it&apos;s set up for this app (Microsoft app registration).</p>
                )}
            </div>
        </div>
    );
}
