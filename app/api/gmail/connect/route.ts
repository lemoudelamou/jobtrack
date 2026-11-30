import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { getValidSession } from "@/lib/auth/session";
import { appOrigin, authUrl, disconnect, gmailConfigured } from "@/lib/gmail/connection";
import { unauthorized, withErrorHandling } from "@/lib/api/server";

const STATE_COOKIE = "jt-gmail-state";

/** GET: start connecting Gmail (redirects to Google's consent screen). */
export const GET = withErrorHandling(async (request) => {
    const session = await getValidSession();
    if (!session?.user?.id) return NextResponse.redirect(new URL("/login?callbackUrl=/radar", request.url));
    if (!gmailConfigured()) return NextResponse.redirect(new URL("/radar?gmail=unavailable", request.url));

    // Where to come back to: the radar (default), Settings or the dashboard.
    const asked = new URL(request.url).searchParams.get("from");
    const from = asked === "settings" || asked === "dashboard" ? asked : "radar";

    // CSRF protection: the state must come back unchanged to this browser.
    const state = randomBytes(24).toString("base64url");
    (await cookies()).set(STATE_COOKIE, `${session.user.id}.${state}.${from}`, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/api/gmail",
        maxAge: 10 * 60,
    });

    const origin = appOrigin(new URL(request.url).origin);
    return NextResponse.redirect(authUrl(state, origin, session.user.email ?? undefined));
});

/** DELETE: disconnect Gmail and revoke access. */
export const DELETE = withErrorHandling(async () => {
    const session = await getValidSession();
    if (!session?.user?.id) return unauthorized();
    await disconnect(session.user.id);
    return NextResponse.json({ ok: true });
});
