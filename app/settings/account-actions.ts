"use server";

import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";

import { signOut, updateSession } from "@/auth";
import { prisma } from "@/lib/prisma";
import { getValidSession } from "@/lib/auth/session";
import { isArgon2Hash, verifyPassword } from "@/lib/auth/password";
import { THEME_COOKIE, parseTheme, type ThemePreference } from "@/lib/theme-preference";

export type ActionResult = { error?: string; success?: string };

async function requireUserId() {
    const session = await getValidSession();
    if (!session?.user?.id) throw new Error("Unauthorized");
    return session.user.id;
}

/* -------------------------------------------------------------------------- */
/* Profile                                                                    */
/* -------------------------------------------------------------------------- */

export async function updateName(name: string): Promise<ActionResult> {
    const userId = await requireUserId();
    const value = name.trim().replace(/\s+/g, " ");

    if (!value) return { error: "Enter your name." };
    if (value.length > 100) return { error: "Keep your name under 100 characters." };

    await prisma.user.update({ where: { id: userId }, data: { name: value } });
    await updateSession({ user: { name: value } });

    revalidatePath("/", "layout");
    return { success: "Name saved." };
}

/* -------------------------------------------------------------------------- */
/* Appearance                                                                 */
/* -------------------------------------------------------------------------- */

export async function saveTheme(theme: ThemePreference): Promise<ActionResult> {
    const value = parseTheme(theme);
    const jar = await cookies();

    if (value === "system") {
        jar.delete(THEME_COOKIE);
    } else {
        jar.set(THEME_COOKIE, value, {
            path: "/",
            maxAge: 60 * 60 * 24 * 365,
            sameSite: "lax",
            httpOnly: false,
        });
    }

    return { success: "Theme saved." };
}

/* -------------------------------------------------------------------------- */
/* Delete account                                                             */
/* -------------------------------------------------------------------------- */

const DELETE_CONFIRMATION = "DELETE";

/**
 * Deletes the user and everything tied to them (applications, CV, radar
 * matches, passkeys, linked accounts...) through the schema's cascades.
 * Accounts with a password must confirm it.
 */
export async function deleteAccount(
    _previous: ActionResult | undefined,
    formData: FormData,
): Promise<ActionResult> {
    const userId = await requireUserId();

    const confirmation = String(formData.get("confirmation") ?? "").trim();
    const password = String(formData.get("password") ?? "");

    if (confirmation !== DELETE_CONFIRMATION) {
        return { error: `Type ${DELETE_CONFIRMATION} to confirm.` };
    }

    const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { passwordHash: true },
    });

    if (!user) return { error: "Your account was already deleted." };

    if (user.passwordHash) {
        if (!password) return { error: "Enter your password to confirm." };

        const valid = isArgon2Hash(user.passwordHash)
            ? await verifyPassword(password, user.passwordHash)
            : await bcrypt.compare(password, user.passwordHash);

        if (!valid) return { error: "That password is incorrect." };
    }

    await prisma.$transaction([
        prisma.passkeyChallenge.deleteMany({ where: { userId } }),
        prisma.user.delete({ where: { id: userId } }),
    ]);

    (await cookies()).delete(THEME_COOKIE);

    await signOut({ redirectTo: "/login?deleted=true" });
    return {};
}
