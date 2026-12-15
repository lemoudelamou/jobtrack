"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { AlertTriangle } from "lucide-react";

import { deleteAccount, type ActionResult } from "@/app/settings/account-actions";
import { button, cx, field } from "@/lib/ui";

const CONFIRM_WORD = "DELETE";

export default function DeleteAccount({ hasPassword }: { hasPassword: boolean }) {
    const [open, setOpen] = useState(false);
    const [typed, setTyped] = useState("");
    const [state, action, pending] = useActionState<ActionResult | undefined, FormData>(deleteAccount, undefined);
    const dialogRef = useRef<HTMLDialogElement>(null);

    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return;
        if (open && !dialog.open) dialog.showModal();
        if (!open && dialog.open) dialog.close();
    }, [open]);

    function close() {
        if (pending) return;
        setOpen(false);
        setTyped("");
    }

    return (
        <>
            <div className="flex flex-wrap items-center justify-between gap-4">
                <p className="max-w-lg text-sm leading-6 text-ink-2">
                    This permanently removes your applications, CV, radar matches, passkeys and linked
                    accounts. There is no undo.
                </p>
                <button type="button" onClick={() => setOpen(true)} className={button.danger}>
                    Delete account
                </button>
            </div>

            <dialog
                ref={dialogRef}
                onClose={close}
                onClick={(e) => e.target === dialogRef.current && close()}
                aria-labelledby="delete-title"
                className="m-auto w-[calc(100%-2rem)] max-w-md rounded-3xl bg-transparent p-0 text-ink backdrop:bg-black/50 backdrop:backdrop-blur-sm"
            >
                <form action={action} className="panel jt-pop rounded-3xl bg-[var(--canvas)]! p-6">
                    <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-rejected-soft text-rejected-ink">
                        <AlertTriangle className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <h2 id="delete-title" className="mt-4 text-xl font-extrabold tracking-[-0.02em]">
                        Delete your account?
                    </h2>
                    <p className="mt-1.5 text-sm leading-6 text-muted">
                        Everything in JobTrack goes with it. Type{" "}
                        <strong className="font-bold text-ink">{CONFIRM_WORD}</strong> to confirm.
                    </p>

                    <div className="mt-5 space-y-4">
                        <div>
                            <label htmlFor="delete-confirmation" className={field.label}>
                                Confirmation
                            </label>
                            <input
                                id="delete-confirmation"
                                name="confirmation"
                                value={typed}
                                onChange={(e) => setTyped(e.target.value)}
                                autoComplete="off"
                                spellCheck={false}
                                placeholder={CONFIRM_WORD}
                                className={field.input}
                            />
                        </div>
                        {hasPassword && (
                            <div>
                                <label htmlFor="delete-password" className={field.label}>
                                    Password
                                </label>
                                <input
                                    id="delete-password"
                                    name="password"
                                    type="password"
                                    autoComplete="current-password"
                                    required
                                    className={field.input}
                                />
                            </div>
                        )}
                        {state?.error && (
                            <p role="alert" className="rounded-xl border border-rejected-line bg-rejected-soft px-3 py-2 text-sm font-medium text-rejected-ink">
                                {state.error}
                            </p>
                        )}
                    </div>

                    <div className="mt-6 flex justify-end gap-2">
                        <button type="button" onClick={close} disabled={pending} className={button.secondary}>
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={pending || typed.trim() !== CONFIRM_WORD}
                            className={cx(button.danger)}
                        >
                            {pending ? "Deleting…" : "Delete forever"}
                        </button>
                    </div>
                </form>
            </dialog>
        </>
    );
}
