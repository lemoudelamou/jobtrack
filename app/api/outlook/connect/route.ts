import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { getValidSession } from "@/lib/auth/session";
import { appOrigin } from "@/lib/mail/accounts";
import { authUrl, configured } from "@/lib/mail/outlook";
import { returnPath } from "@/lib/mail/return-path";
import { withErrorHandling } from "@/lib/api/server";

const STATE_COOKIE = "jt-outlook-state";

/** GET: start connecting an Outlook mailbox (redirects to Microsoft's sign-in). */
export const GET = withErrorHandling(async (request) => {
    const asked = new URL(request.url).searchParams.get("from");
    const from = asked === "radar" || asked === "dashboard" ? asked : "settings";

    const session = await getValidSession();
    if (!session?.user?.id) return NextResponse.redirect(new URL("/login?callbackUrl=/settings", request.url));
    if (!configured()) return NextResponse.redirect(new URL(returnPath(from, "outlook", "unavailable"), request.url));

    // CSRF protection: the state must come back unchanged to this browser.
    const state = randomBytes(24).toString("base64url");
    (await cookies()).set(STATE_COOKIE, `${session.user.id}.${state}.${from}`, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/api/outlook",
        maxAge: 10 * 60,
    });

    return NextResponse.redirect(authUrl(state, appOrigin(new URL(request.url).origin)));
});
