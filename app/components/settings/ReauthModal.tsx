"use client";

import {
    useActionState,
    useEffect,
    useRef,
    useState,
} from "react";

import { button, cx, field } from "@/lib/ui";

type ReauthState = {
    error?: string;
};

type ReauthModalProps = {
    provider: "google" | "github";
    providerName: string;
    icon: React.ReactNode;
    action: (
        previousState: ReauthState | undefined,
        formData: FormData,
    ) => Promise<
        ReauthState | void
    >;
};

export default function ReauthModal({
    provider,
    providerName,
    icon,
    action,
}: ReauthModalProps) {
    const [open, setOpen] =
        useState(false);

    const [state, formAction, pending] =
        useActionState<
            ReauthState | undefined,
            FormData
        >(
            async (previousState, formData) =>
                (await action(
                    previousState,
                    formData,
                )) ?? undefined,
            undefined,
        );

    const passwordRef =
        useRef<HTMLInputElement>(null);

    useEffect(() => {
        if (open) {
            window.setTimeout(() => {
                passwordRef.current?.focus();
            }, 50);
        }
    }, [open]);

    useEffect(() => {
        if (state?.error) {
            passwordRef.current?.focus();
        }
    }, [state]);

    function closeModal() {
        if (pending) {
            return;
        }

        setOpen(false);
    }

    return (
        <>
            <div className="flex items-center justify-between gap-4 px-5 py-4 sm:px-6">
                <div className="flex min-w-0 items-center gap-3.5">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-[var(--glass-line)] bg-[var(--glass-strong)] text-ink">
                        {icon}
                    </span>

                    <div>
                        <p className="text-sm font-bold text-ink">
                            {providerName}
                        </p>

                        <p className="truncate text-xs text-muted">
                            Sign in with your{" "}
                            {providerName} account
                        </p>
                    </div>
                </div>

                <button
                    type="button"
                    onClick={() => {
                        setOpen(true);
                    }}
                    className={cx(button.secondary, "h-8 shrink-0 px-3.5")}
                >
                    Connect
                </button>
            </div>

            {open && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4 py-6 backdrop-blur-sm"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby={`reauth-title-${provider}`}
                    onMouseDown={(event) => {
                        if (
                            event.target ===
                            event.currentTarget
                        ) {
                            closeModal();
                        }
                    }}
                >
                    <div className="panel jt-pop w-full max-w-md overflow-hidden rounded-3xl bg-[var(--canvas)]!">
                        <div className="px-6 pt-6">
                            <div className="flex items-start gap-3">
                                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-[var(--glass-line)] bg-[var(--glass-strong)] text-ink">
                                    {icon}
                                </span>

                                <div>
                                    <h2
                                        id={`reauth-title-${provider}`}
                                        className="text-lg font-extrabold tracking-[-0.02em] text-ink"
                                    >
                                        Connect{" "}
                                        {providerName}
                                    </h2>

                                    <p className="mt-1 text-sm leading-6 text-muted">
                                        Confirm your
                                        password to
                                        connect this
                                        account to
                                        JobTrack.
                                    </p>
                                </div>
                            </div>
                        </div>

                        <form
                            action={formAction}
                            className="px-6 pb-6 pt-5"
                        >
                            <input
                                type="hidden"
                                name="provider"
                                value={provider}
                            />

                            {state?.error && (
                                <div role="alert"
                                    className="mb-4 rounded-xl border border-rejected-line bg-rejected-soft px-3 py-2 text-sm font-medium text-rejected-ink">
                                    {state.error}
                                </div>
                            )}

                            <div>
                                <label
                                    htmlFor={`reauth-password-${provider}`}
                                    className={field.label}
                                >
                                    Password
                                </label>

                                <input
                                    ref={passwordRef}
                                    id={`reauth-password-${provider}`}
                                    name="password"
                                    type="password"
                                    required
                                    maxLength={128}
                                    autoComplete="current-password"
                                    placeholder="Enter your password"
                                    disabled={pending}
                                    className={field.input}
                                />
                            </div>

                            <div className="mt-6 flex items-center justify-end gap-3">
                                <button
                                    type="button"
                                    onClick={
                                        closeModal
                                    }
                                    disabled={
                                        pending
                                    }
                                    className={button.secondary}
                                >
                                    Cancel
                                </button>

                                <button
                                    type="submit"
                                    disabled={
                                        pending
                                    }
                                    className={button.primary}
                                >
                                    {pending
                                        ? "Connecting…"
                                        : "Confirm & connect"}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </>
    );
}