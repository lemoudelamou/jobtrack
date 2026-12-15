"use server";

import { redirect } from "next/navigation";

import { signIn, auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { hasRecentReauthentication, reauthenticateUser } from "@/lib/auth/reauth";
import {
    getReauthRateLimitRemainingMs,
    isReauthRateLimited,
} from "@/lib/auth/rate-limit";

/*
 * Linking Google / GitHub to an existing account. Accounts with a password
 * must confirm it first (see ReauthModal) so a stolen session can't attach
 * an attacker's login.
 */

export async function connectProvider(formData: FormData) {
    const provider = formData.get("provider");

    if (provider !== "google" && provider !== "github") {
        return;
    }

    const session = await auth();

    if (!session?.user?.email) {
        redirect("/login");
    }

    const user = await prisma.user.findUnique({
        where: {
            email: session.user.email,
        },
        select: {
            id: true,
            passwordHash: true,
            accounts: {
                where: {
                    provider,
                },
                select: {
                    id: true,
                },
            },
        },
    });

    if (!user) {
        redirect("/login");
    }

    if (user.accounts.length > 0) {
        redirect("/settings");
    }

    if (user.passwordHash) {
        const reauthenticated = await hasRecentReauthentication(user.id);

        if (!reauthenticated) {
            redirect("/settings");
        }
    }

    await signIn(provider, {
        redirectTo: "/settings?connected=success",
    });
}

export async function reauthenticateAndConnect(
    _previousState: unknown,
    formData: FormData,
): Promise<{ error?: string }> {
    const provider = formData.get("provider");

    if (provider !== "google" && provider !== "github") {
        return {
            error: "Invalid sign-in provider.",
        };
    }

    const password = formData.get("password");

    if (typeof password !== "string" || !password) {
        return {
            error: "Please enter your password.",
        };
    }

    const session = await auth();

    if (!session?.user?.email) {
        redirect("/login");
    }

    const user = await prisma.user.findUnique({
        where: {
            email: session.user.email,
        },
        select: {
            id: true,
            passwordHash: true,
            accounts: {
                where: {
                    provider,
                },
                select: {
                    id: true,
                },
            },
        },
    });

    if (!user) {
        redirect("/login");
    }

    if (user.accounts.length > 0) {
        redirect("/settings");
    }

    if (user.passwordHash) {
        const alreadyReauthenticated = await hasRecentReauthentication(
            user.id,
        );

        if (!alreadyReauthenticated) {
            const rateLimited = await isReauthRateLimited(user.id);

            if (rateLimited) {
                const remainingMs = await getReauthRateLimitRemainingMs(
                    user.id,
                );

                const remainingMinutes = Math.max(
                    1,
                    Math.ceil(remainingMs / 60_000),
                );

                return {
                    error: `Too many failed attempts. Please wait ${remainingMinutes} minute${remainingMinutes === 1 ? "" : "s"
                        } before trying again.`,
                };
            }

            const valid = await reauthenticateUser(user.id, password);

            if (!valid) {
                return {
                    error: "Incorrect password. Please try again.",
                };
            }
        }
    }

    await signIn(provider, {
        redirectTo: "/settings?connected=success",
    });

    return {};
}
