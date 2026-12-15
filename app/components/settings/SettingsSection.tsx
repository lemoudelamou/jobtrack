import { cx } from "@/lib/ui";

export function SettingsSection({
    id,
    title,
    description,
    children,
}: {
    id: string;
    title: string;
    description?: string;
    children: React.ReactNode;
}) {
    return (
        <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-28 jt-enter">
            <div className="mb-3 px-1">
                <h2 id={`${id}-title`} className="text-lg font-extrabold tracking-[-0.02em] text-ink">
                    {title}
                </h2>
                {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
            </div>
            <div className="space-y-4">{children}</div>
        </section>
    );
}

export function SettingsCard({
    title,
    description,
    icon,
    action,
    tone = "default",
    children,
    flush = false,
}: {
    title?: string;
    description?: string;
    icon?: React.ReactNode;
    action?: React.ReactNode;
    tone?: "default" | "danger";
    children?: React.ReactNode;
    /** Let children (e.g. row lists) run edge to edge. */
    flush?: boolean;
}) {
    return (
        <div
            className={cx(
                "panel overflow-hidden rounded-3xl",
                tone === "danger" && "border-rejected-line!",
            )}
        >
            {title && (
                <div className="flex items-start justify-between gap-4 px-5 pt-5 sm:px-6">
                    <div className="flex min-w-0 items-start gap-3">
                        {icon && (
                            <span
                                className={cx(
                                    "flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl",
                                    tone === "danger"
                                        ? "bg-rejected-soft text-rejected-ink"
                                        : "bg-accent-soft text-accent",
                                )}
                            >
                                {icon}
                            </span>
                        )}
                        <div className="min-w-0">
                            <h3 className="text-[15px] font-bold text-ink">{title}</h3>
                            {description && (
                                <p className="mt-0.5 text-sm leading-6 text-muted">{description}</p>
                            )}
                        </div>
                    </div>
                    {action}
                </div>
            )}
            {children && <div className={cx(flush ? "mt-4" : "px-5 pb-6 pt-5 sm:px-6", !title && !flush && "pt-6")}>{children}</div>}
            {!children && title && <div className="pb-5" />}
        </div>
    );
}

export function SettingsBanner({
    tone,
    children,
}: {
    tone: "success" | "info";
    children: React.ReactNode;
}) {
    return (
        <div
            role="status"
            className={cx(
                "jt-pop flex items-center gap-3 rounded-2xl border px-4 py-3 text-sm font-medium backdrop-blur-xl",
                tone === "success"
                    ? "border-offer-line bg-offer-soft text-offer-ink"
                    : "border-[var(--glass-line)] bg-[var(--glass)] text-ink-2",
            )}
        >
            <span
                aria-hidden="true"
                className={cx("h-2 w-2 shrink-0 rounded-full", tone === "success" ? "bg-offer" : "bg-accent")}
            />
            {children}
        </div>
    );
}
