"use client";

import { useState, useTransition } from "react";
import { Monitor, Moon, Sun } from "lucide-react";

import { saveTheme } from "@/app/settings/account-actions";
import type { ThemePreference } from "@/lib/theme-preference";
import { cx } from "@/lib/ui";

const OPTIONS: Array<{ value: ThemePreference; label: string; hint: string; icon: typeof Sun }> = [
    { value: "light", label: "Light", hint: "Bright and airy", icon: Sun },
    { value: "dark", label: "Dark", hint: "Easy on the eyes", icon: Moon },
    { value: "system", label: "System", hint: "Match your device", icon: Monitor },
];

/* Mini preview of the app in each theme. */
function Preview({ theme }: { theme: ThemePreference }) {
    const dark = "bg-[#0b0820]";
    const light = "bg-[#f6f4ff]";
    const half = (isDark: boolean) => (
        <div className={cx("relative h-full flex-1 overflow-hidden", isDark ? dark : light)}>
            <div className="absolute -left-4 -top-6 h-14 w-14 rounded-full bg-violet-500/60 blur-lg" />
            <div className="absolute -right-3 top-4 h-12 w-12 rounded-full bg-pink-500/50 blur-lg" />
            <div className="relative flex flex-col gap-1.5 p-2.5">
                <span className={cx("h-1.5 w-8 rounded-full", isDark ? "bg-white/80" : "bg-indigo-950/70")} />
                <span className={cx("h-4 rounded-md", isDark ? "bg-white/10" : "bg-white/80")} />
                <span className={cx("h-4 w-3/4 rounded-md", isDark ? "bg-white/10" : "bg-white/80")} />
            </div>
        </div>
    );
    return (
        <div aria-hidden="true" className="flex h-20 overflow-hidden rounded-xl border border-[var(--glass-line)]">
            {theme === "system" ? (
                <>
                    {half(false)}
                    {half(true)}
                </>
            ) : (
                half(theme === "dark")
            )}
        </div>
    );
}

/* Switch the page right away; the cookie keeps it on the next load. */
function applyTheme(theme: ThemePreference) {
    const root = document.documentElement;
    if (theme === "system") root.removeAttribute("data-theme");
    else root.setAttribute("data-theme", theme);
}

export default function ThemePicker({ initial }: { initial: ThemePreference }) {
    const [theme, setTheme] = useState<ThemePreference>(initial);
    const [, startTransition] = useTransition();

    function choose(next: ThemePreference) {
        setTheme(next);
        applyTheme(next);
        startTransition(() => void saveTheme(next));
    }

    return (
        <div role="radiogroup" aria-label="Theme" className="grid gap-3 sm:grid-cols-3">
            {OPTIONS.map(({ value, label, hint, icon: Icon }) => {
                const selected = theme === value;
                return (
                    <button
                        key={value}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => choose(value)}
                        className={cx(
                            "group rounded-2xl border p-2.5 text-left transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-0.5",
                            selected
                                ? "border-accent bg-[var(--glass-strong)] shadow-[0_0_0_3px_rgba(var(--accent-rgb),0.2)]"
                                : "border-[var(--glass-line)] bg-[var(--glass)] hover:border-accent-line",
                        )}
                    >
                        <Preview theme={value} />
                        <span className="mt-2.5 flex items-center justify-between gap-2 px-1">
                            <span className="flex items-center gap-2">
                                <Icon className="h-4 w-4 text-ink-2" aria-hidden="true" />
                                <span className="text-sm font-bold text-ink">{label}</span>
                            </span>
                            <span
                                aria-hidden="true"
                                className={cx(
                                    "h-4 w-4 rounded-full border-2 transition-colors",
                                    selected ? "border-accent bg-accent shadow-[inset_0_0_0_2px_var(--canvas)]" : "border-line-strong",
                                )}
                            />
                        </span>
                        <span className="mt-0.5 block px-1 pb-0.5 text-xs text-muted">{hint}</span>
                    </button>
                );
            })}
        </div>
    );
}
