"use client";

import { useState } from "react";
import { Mail } from "lucide-react";

import { apiRequest } from "@/lib/api/client";
import { button, cx } from "@/lib/ui";
import { timeAgo } from "./types";

export type GmailInfo = {
    available: boolean;
    status: { email: string; lastSyncAt: string | null; lastError: string | null } | null;
};

/** Connect / disconnect Gmail for job alert emails, shown in the radar's side rail. */
export default function AlertEmails({
    gmail,
    onChange,
    from = "radar",
    bare = false,
}: {
    gmail: GmailInfo;
    onChange: () => void;
    /** Where Google sends you back to after connecting. */
    from?: "radar" | "settings";
    /** Without its own panel and heading (inside a Settings card). */
    bare?: boolean;
}) {
    const [busy, setBusy] = useState(false);
    const status = gmail.status;
    const connectHref = `/api/gmail/connect?from=${from}`;

    async function disconnect() {
        if (!window.confirm("Disconnect Gmail? JobTrack will stop reading your job alert emails.")) return;
        setBusy(true);
        try {
            await apiRequest("/api/gmail/connect", { method: "DELETE" });
            onChange();
        } finally {
            setBusy(false);
        }
    }

    const body = (
        <>

            {!gmail.available ? (
                <p className="mt-2 text-xs leading-5 text-muted">Needs Google sign-in to be set up for this app.</p>
            ) : status ? (
                <>
                    <p className="mt-2 flex items-start gap-2.5 text-sm">
                        <span
                            aria-hidden="true"
                            className={cx("mt-1.5 h-2 w-2 shrink-0 rounded-full", status.lastError ? "bg-interview" : "live-dot bg-accent")}
                        />
                        <span className="min-w-0">
                            <span className="block truncate font-medium text-ink">{status.email}</span>
                            <span className="block text-xs text-muted">
                                {status.lastError
                                    ? status.lastError
                                    : status.lastSyncAt
                                      ? `Alerts read ${timeAgo(status.lastSyncAt)}`
                                      : "Alerts are read on the next update"}
                            </span>
                        </span>
                    </p>
                    <div className="mt-3 flex gap-2">
                        {status.lastError && (
                            <a href={connectHref} className={cx(button.secondary, "h-7 px-3 text-xs")}>
                                Reconnect
                            </a>
                        )}
                        <button type="button" onClick={disconnect} disabled={busy} className={cx(button.ghost, "h-7 px-2.5 text-xs")}>
                            Disconnect
                        </button>
                    </div>
                </>
            ) : (
                <>
                    <p className={cx("mt-2 text-xs leading-5 text-muted", bare && "hidden")}>
                        Get the full volume of StepStone, LinkedIn, Indeed and XING: connect Gmail and the radar ranks every
                        job from your alert emails against your CV. Read-only, and only alert emails are read.
                    </p>
                    <a href={connectHref} className={cx(button.primary, "mt-3 h-8 text-xs", !bare && "w-full")}>
                        Connect Gmail
                    </a>
                </>
            )}
        </>
    );

    if (bare) return <div>{body}</div>;

    return (
        <section className="panel p-4">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-ink">
                <Mail className="h-4 w-4 text-muted" strokeWidth={1.75} aria-hidden="true" />
                Job alert emails
            </h2>
            {body}
        </section>
    );
}
