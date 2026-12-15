"use client";

import { useEffect, useState } from "react";
import { BookmarkPlus, Mail, Palette, ShieldCheck, Trash2, UserRound, type LucideIcon } from "lucide-react";

import { cx } from "@/lib/ui";

type SettingsNavItem = { id: string; label: string; icon: LucideIcon; danger?: boolean };

const ITEMS: SettingsNavItem[] = [
    { id: "profile", label: "Profile", icon: UserRound },
    { id: "security", label: "Sign-in & security", icon: ShieldCheck },
    { id: "connected-apps", label: "Connected apps", icon: Mail },
    { id: "browser-button", label: "Save from job sites", icon: BookmarkPlus },
    { id: "appearance", label: "Appearance", icon: Palette },
    { id: "danger", label: "Delete account", icon: Trash2, danger: true },
];

/**
 * Section menu for the settings page: a sticky list on desktop, a row of
 * pills on mobile. Highlights the section currently in view.
 */
export default function SettingsNav({ items = ITEMS }: { items?: SettingsNavItem[] }) {
    const [active, setActive] = useState(items[0]?.id);

    useEffect(() => {
        const sections = items
            .map((item) => document.getElementById(item.id))
            .filter((el): el is HTMLElement => Boolean(el));

        const observer = new IntersectionObserver(
            (entries) => {
                const visible = entries
                    .filter((entry) => entry.isIntersecting)
                    .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
                if (visible[0]) setActive(visible[0].target.id);
            },
            { rootMargin: "-15% 0px -65% 0px" },
        );

        sections.forEach((section) => observer.observe(section));
        return () => observer.disconnect();
    }, [items]);

    return (
        <nav aria-label="Settings sections" className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none] lg:mx-0 lg:overflow-visible lg:px-0">
            <ul className="flex gap-1.5 lg:flex-col lg:gap-1">
                {items.map(({ id, label, icon: Icon, danger }) => {
                    const current = active === id;
                    return (
                        <li key={id} className="shrink-0">
                            <a
                                href={`#${id}`}
                                aria-current={current ? "true" : undefined}
                                onClick={() => setActive(id)}
                                className={cx(
                                    "flex items-center gap-2.5 whitespace-nowrap rounded-full px-3.5 py-2 text-sm font-semibold transition-colors",
                                    current
                                        ? "bg-btn text-btn-fg shadow-[0_8px_24px_-12px_rgba(var(--accent-rgb),0.9)]"
                                        : danger
                                          ? "border border-[var(--glass-line)] bg-[var(--glass)] text-rejected-ink backdrop-blur-xl hover:bg-[var(--glass-strong)] lg:border-transparent lg:bg-transparent lg:backdrop-blur-none"
                                          : "border border-[var(--glass-line)] bg-[var(--glass)] text-ink-2 backdrop-blur-xl hover:bg-[var(--glass-strong)] hover:text-ink lg:border-transparent lg:bg-transparent lg:backdrop-blur-none",
                                )}
                            >
                                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                                {label}
                            </a>
                        </li>
                    );
                })}
            </ul>
        </nav>
    );
}
