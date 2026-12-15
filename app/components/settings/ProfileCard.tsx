"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Pencil, X } from "lucide-react";

import { updateName } from "@/app/settings/account-actions";
import { getInitials } from "@/lib/theme";
import { button, cx, field } from "@/lib/ui";

type Props = {
    name: string | null;
    email: string | null;
    image: string | null;
    memberSince: string;
    methods: string[];
};

export default function ProfileCard({ name, email, image, memberSince, methods }: Props) {
    const router = useRouter();
    const [editing, setEditing] = useState(false);
    const [value, setValue] = useState(name ?? "");
    const [saved, setSaved] = useState(name ?? "");
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [pending, startTransition] = useTransition();
    const inputRef = useRef<HTMLInputElement>(null);

    const display = saved || email?.split("@")[0] || "You";

    function startEditing() {
        setValue(saved);
        setError(null);
        setNotice(null);
        setEditing(true);
        window.setTimeout(() => inputRef.current?.select(), 0);
    }

    function cancel() {
        setValue(saved);
        setError(null);
        setEditing(false);
    }

    function save(event: React.FormEvent) {
        event.preventDefault();
        if (value.trim() === saved) return cancel();

        startTransition(async () => {
            const result = await updateName(value);
            if (result.error) {
                setError(result.error);
                return;
            }
            setSaved(value.trim().replace(/\s+/g, " "));
            setEditing(false);
            setNotice(result.success ?? null);
            router.refresh();
        });
    }

    return (
        <div className="panel overflow-hidden rounded-3xl">
            {/* Banner */}
            <div
                aria-hidden="true"
                className="relative h-24 overflow-hidden bg-[linear-gradient(120deg,#8b5cf6,#ec4899_55%,#3b82f6)] sm:h-28"
            >
                <div className="absolute -left-10 -top-16 h-48 w-48 rounded-full bg-white/25 blur-2xl" />
                <div className="absolute -bottom-20 right-10 h-48 w-48 rounded-full bg-fuchsia-200/30 blur-2xl" />
            </div>

            <div className="px-5 pb-6 sm:px-6">
                <div className="relative -mt-10 flex flex-wrap items-end justify-between gap-4">
                    {image ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                            src={image}
                            alt=""
                            referrerPolicy="no-referrer"
                            className="h-20 w-20 rounded-3xl object-cover ring-4 ring-[var(--canvas)]"
                        />
                    ) : (
                        <span className="flex h-20 w-20 items-center justify-center rounded-3xl bg-[linear-gradient(135deg,#fde68a,#f472b6)] text-2xl font-extrabold text-[#1e1b4b] ring-4 ring-[var(--canvas)]">
                            {getInitials(display)}
                        </span>
                    )}

                    {!editing && (
                        <button type="button" onClick={startEditing} className={button.secondary}>
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            Edit name
                        </button>
                    )}
                </div>

                {editing ? (
                    <form onSubmit={save} className="mt-4 max-w-md">
                        <label htmlFor="profile-name" className={field.label}>
                            Your name
                        </label>
                        <div className="flex items-center gap-2">
                            <input
                                ref={inputRef}
                                id="profile-name"
                                value={value}
                                maxLength={100}
                                autoComplete="name"
                                onChange={(e) => setValue(e.target.value)}
                                onKeyDown={(e) => e.key === "Escape" && cancel()}
                                aria-invalid={Boolean(error)}
                                aria-describedby={error ? "profile-name-error" : undefined}
                                className={field.input}
                            />
                            <button
                                type="submit"
                                disabled={pending}
                                aria-label="Save name"
                                className={cx(button.primary, "w-9 shrink-0 px-0")}
                            >
                                <Check className="h-4 w-4" />
                            </button>
                            <button
                                type="button"
                                onClick={cancel}
                                disabled={pending}
                                aria-label="Cancel"
                                className={cx(button.secondary, "w-9 shrink-0 px-0")}
                            >
                                <X className="h-4 w-4" />
                            </button>
                        </div>
                        {error && (
                            <p id="profile-name-error" className="mt-1.5 text-xs font-medium text-rejected-ink">
                                {error}
                            </p>
                        )}
                    </form>
                ) : (
                    <div className="mt-4">
                        <p className="text-2xl font-extrabold tracking-[-0.03em] text-ink">{display}</p>
                        <p className="mt-0.5 text-sm text-muted">{email}</p>
                        {notice && <p className="mt-2 text-xs font-semibold text-offer-ink">{notice}</p>}
                    </div>
                )}

                <dl className="mt-5 grid gap-3 text-sm sm:grid-cols-2">
                    <div className="rounded-2xl border border-[var(--glass-line)] bg-[var(--glass)] px-4 py-3">
                        <dt className="text-xs font-semibold text-muted">Member since</dt>
                        <dd className="mt-0.5 font-semibold text-ink">{memberSince}</dd>
                    </div>
                    <div className="rounded-2xl border border-[var(--glass-line)] bg-[var(--glass)] px-4 py-3">
                        <dt className="text-xs font-semibold text-muted">Sign-in methods</dt>
                        <dd className="mt-0.5 font-semibold text-ink">{methods.join(", ") || "None"}</dd>
                    </div>
                </dl>
            </div>
        </div>
    );
}
