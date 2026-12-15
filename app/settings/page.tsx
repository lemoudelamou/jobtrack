import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import {
    ArrowUpRight,
    Check,
    Fingerprint,
    KeyRound,
    LockKeyhole,
    Mail,
    ShieldCheck,
} from "lucide-react";

import { getValidSession } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";
import { THEME_COOKIE, parseTheme } from "@/lib/theme-preference";
import { button, cx } from "@/lib/ui";

import Navbar from "@/app/components/navbar/Navbar";
import PasskeyManager from "@/app/components/auth/PasskeyManager";
import PasswordChangeForm from "@/app/components/ChangePasswordForm";
import ReauthModal from "@/app/components/settings/ReauthModal";
import SettingsNav from "@/app/components/settings/SettingsNav";
import { SettingsBanner, SettingsCard, SettingsSection } from "@/app/components/settings/SettingsSection";
import ProfileCard from "@/app/components/settings/ProfileCard";
import ThemePicker from "@/app/components/settings/ThemePicker";
import DeleteAccount from "@/app/components/settings/DeleteAccount";
import BrowserButton from "@/app/components/settings/BrowserButton";
import MailAccounts from "@/app/components/settings/MailAccounts";
import { listAccounts, providerConfigured } from "@/lib/mail/accounts";
import { GoogleLogo } from "@/app/components/auth/AuthSplit";

import { connectProvider, reauthenticateAndConnect } from "./provider-actions";

type SettingsPageProps = {
    searchParams: Promise<{ connected?: string; passkey?: string; gmail?: string; outlook?: string }>;
};

function GitHubLogo({ className = "h-5 w-5" }: { className?: string }) {
    return (
        <svg viewBox="0 0 24 24" aria-hidden="true" className={className} fill="currentColor">
            <path d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.52-1.33-1.28-1.69-1.28-1.69-1.04-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.41-2.69 5.39-5.25 5.67.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5Z" />
        </svg>
    );
}

export default async function SettingsPage({ searchParams }: SettingsPageProps) {
    const session = await getValidSession();
    if (!session?.user?.id) redirect("/login");

    const [params, jar] = await Promise.all([searchParams, cookies()]);

    const user = await prisma.user.findUnique({
        where: { id: session.user.id },
        select: {
            name: true,
            email: true,
            image: true,
            createdAt: true,
            passwordHash: true,
            accounts: { select: { provider: true } },
            passkeys: {
                select: { id: true, deviceType: true, backedUp: true, createdAt: true },
                orderBy: { createdAt: "desc" },
            },
        },
    });
    if (!user) redirect("/login");

    const mailAccounts = (await listAccounts(session.user.id)).map((a) => {
        const times = [a.lastSyncAt, a.inboxSyncAt].filter(Boolean).map((d) => new Date(d!).getTime());
        return {
            id: a.id,
            provider: a.provider,
            email: a.email,
            lastChecked: times.length ? new Date(Math.max(...times)).toISOString() : null,
            error: a.inboxError ?? a.lastError,
        };
    });
    const mailAvailable = { gmail: providerConfigured("gmail"), outlook: providerConfigured("outlook") };
    const mailNotice = params.gmail ? { name: "Gmail", status: params.gmail } : params.outlook ? { name: "Outlook", status: params.outlook } : null;

    const providers = new Set(user.accounts.map((a) => a.provider));
    const hasPassword = Boolean(user.passwordHash);
    const hasGoogle = providers.has("google");
    const hasGitHub = providers.has("github");
    const passkeys = user.passkeys;

    const methods = [
        hasPassword && "Password",
        hasGoogle && "Google",
        hasGitHub && "GitHub",
        passkeys.length > 0 && `Passkey${passkeys.length > 1 ? "s" : ""}`,
    ].filter((m): m is string => Boolean(m));

    const memberSince = new Intl.DateTimeFormat("en", { month: "long", year: "numeric" }).format(user.createdAt);

    return (
        <>
            <Navbar />

            <main className="mx-auto w-full max-w-[1520px] px-4 pb-20 pt-6 sm:px-8 sm:pt-10">
                <header className="jt-enter">
                    <p className="text-sm font-semibold text-accent">Account</p>
                    <h1 className="mt-1 text-4xl font-extrabold tracking-[-0.04em] text-ink sm:text-5xl">
                        <span className="text-accent-gradient">Settings</span>
                    </h1>
                    <p className="mt-2 max-w-xl text-sm text-muted sm:text-base">
                        Your profile, how you sign in, and how JobTrack looks.
                    </p>
                </header>

                {(params.connected === "success" || params.passkey || mailNotice) && (
                    <div className="mt-6 space-y-2">
                        {params.connected === "success" && (
                            <SettingsBanner tone="success">Sign-in method connected.</SettingsBanner>
                        )}
                        {mailNotice?.status === "connected" && (
                            <SettingsBanner tone="success">
                                {mailNotice.name} connected. JobTrack now reads job alerts and replies from companies there.
                            </SettingsBanner>
                        )}
                        {mailNotice && mailNotice.status !== "connected" && (
                            <SettingsBanner tone="info">
                                {mailNotice.status === "denied"
                                    ? `${mailNotice.name} wasn't connected: access was declined.`
                                    : mailNotice.status === "expired"
                                      ? "That connection attempt expired. Try again."
                                      : mailNotice.status === "unavailable"
                                        ? `${mailNotice.name} can't be connected until it's set up for this app.`
                                        : `${mailNotice.name} couldn't be connected. Allow read access to your emails, then try again.`}
                            </SettingsBanner>
                        )}
                        {params.passkey === "removed" && (
                            <SettingsBanner tone="success">Passkey removed.</SettingsBanner>
                        )}
                        {params.passkey === "last-method" && (
                            <SettingsBanner tone="info">
                                You can&apos;t remove your only sign-in method. Add a password or connect
                                another account first.
                            </SettingsBanner>
                        )}
                    </div>
                )}

                <div className="mt-8 grid gap-8 lg:grid-cols-[200px_minmax(0,1fr)] lg:gap-10">
                    <aside className="min-w-0 lg:sticky lg:top-24 lg:self-start">
                        <SettingsNav />
                    </aside>

                    <div className="min-w-0 space-y-12">
                        {/* Profile */}
                        <SettingsSection id="profile" title="Profile" description="How you appear in JobTrack.">
                            <ProfileCard
                                name={user.name}
                                email={user.email}
                                image={user.image}
                                memberSince={memberSince}
                                methods={methods}
                            />
                        </SettingsSection>

                        {/* Security */}
                        <SettingsSection
                            id="security"
                            title="Sign-in & security"
                            description="Link several sign-in methods to the same account."
                        >
                            <SettingsCard
                                title="Sign-in methods"
                                description={`${methods.length} active. Keep at least two so you never get locked out.`}
                                icon={<ShieldCheck className="h-5 w-5" />}
                                flush
                            >
                                <ul className="divide-y divide-[var(--glass-line)] border-t border-[var(--glass-line)]">
                                    <ProviderRow
                                        name="Google"
                                        description="Sign in with your Google account"
                                        icon={<GoogleLogo className="h-5 w-5" />}
                                        connected={hasGoogle}
                                        provider="google"
                                        requiresReauth={hasPassword}
                                    />
                                    <ProviderRow
                                        name="GitHub"
                                        description="Sign in with your GitHub account"
                                        icon={<GitHubLogo />}
                                        connected={hasGitHub}
                                        provider="github"
                                        requiresReauth={hasPassword}
                                    />
                                    <ProviderRow
                                        name="Email & password"
                                        description={hasPassword ? "Sign in with your email and password" : "Set a password below to enable it"}
                                        icon={<KeyRound className="h-5 w-5" />}
                                        connected={hasPassword}
                                    />
                                </ul>
                            </SettingsCard>

                            <SettingsCard
                                title="Password"
                                description={
                                    hasPassword
                                        ? "We'll ask for your current password before changing it."
                                        : "You don't have one yet. To add one, confirm a link we send to your email."
                                }
                                icon={<LockKeyhole className="h-5 w-5" />}
                            >
                                <PasswordChangeForm hasPassword={hasPassword} />
                            </SettingsCard>

                            <SettingsCard
                                title="Passkeys"
                                description="Sign in with Face ID, Touch ID or your device PIN instead of a password."
                                icon={<Fingerprint className="h-5 w-5" />}
                            >
                                <PasskeyManager
                                    initialPasskeys={passkeys.map((p) => ({
                                        id: p.id,
                                        deviceType: p.deviceType as "singleDevice" | "multiDevice" | null,
                                        backedUp: p.backedUp,
                                        createdAt: p.createdAt.toISOString(),
                                    }))}
                                    hasOtherSignInMethod={hasPassword || hasGoogle || hasGitHub}
                                />
                            </SettingsCard>
                        </SettingsSection>

                        {/* Connected apps */}
                        <SettingsSection
                            id="connected-apps"
                            title="Connected apps"
                            description="Services JobTrack reads from. One connection, used everywhere in the app."
                        >
                            <SettingsCard
                                title="Mailboxes"
                                description="Connect every address you apply from (several Gmail and Outlook accounts are fine). JobTrack reads job alert emails for the radar, and replies from companies to suggest status changes you confirm. Read-only: it never sends, moves or deletes emails."
                                icon={<Mail className="h-5 w-5" />}
                            >
                                <MailAccounts accounts={mailAccounts} available={mailAvailable} />
                            </SettingsCard>
                        </SettingsSection>

                        {/* Browser button */}
                        <SettingsSection
                            id="browser-button"
                            title="Save from job sites"
                            description="One click on StepStone, Indeed or LinkedIn puts the job on your board."
                        >
                            <SettingsCard>
                                <BrowserButton />
                            </SettingsCard>
                        </SettingsSection>

                        {/* Appearance */}
                        <SettingsSection id="appearance" title="Appearance" description="Saved on this browser.">
                            <SettingsCard>
                                <ThemePicker initial={parseTheme(jar.get(THEME_COOKIE)?.value)} />
                            </SettingsCard>
                        </SettingsSection>

                        {/* Danger zone */}
                        <SettingsSection id="danger" title="Delete account">
                            <SettingsCard tone="danger">
                                <DeleteAccount hasPassword={hasPassword} />
                            </SettingsCard>
                        </SettingsSection>
                    </div>
                </div>
            </main>
        </>
    );
}

function ProviderRow({
    name,
    description,
    icon,
    connected,
    provider,
    requiresReauth = false,
}: {
    name: string;
    description: string;
    icon: React.ReactNode;
    connected: boolean;
    provider?: "google" | "github";
    requiresReauth?: boolean;
}) {
    if (!connected && provider && requiresReauth) {
        return (
            <li>
                <ReauthModal
                    provider={provider}
                    providerName={name}
                    action={reauthenticateAndConnect}
                    icon={icon}
                />
            </li>
        );
    }

    return (
        <li className="flex items-center justify-between gap-4 px-5 py-4 sm:px-6">
            <div className="flex min-w-0 items-center gap-3.5">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-[var(--glass-line)] bg-[var(--glass-strong)] text-ink">
                    {icon}
                </span>
                <div className="min-w-0">
                    <p className="text-sm font-bold text-ink">{name}</p>
                    <p className="truncate text-xs text-muted">{description}</p>
                </div>
            </div>

            {connected ? (
                <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-offer-line bg-offer-soft px-3 py-1 text-xs font-bold text-offer-ink">
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    Connected
                </span>
            ) : provider ? (
                <form action={connectProvider} className="shrink-0">
                    <input type="hidden" name="provider" value={provider} />
                    <button type="submit" className={cx(button.secondary, "h-8 px-3.5")}>
                        Connect
                        <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                </form>
            ) : (
                <span className="shrink-0 rounded-full bg-surface-2 px-3 py-1 text-xs font-semibold text-muted">
                    Not set
                </span>
            )}
        </li>
    );
}
