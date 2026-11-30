import { timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { getValidSession } from "@/lib/auth/session";
import { GmailAccessError, appOrigin, exchangeCode, gmailGet, saveConnection } from "@/lib/gmail/connection";
import { returnPath } from "@/lib/mail/return-path";

const STATE_COOKIE = "jt-gmail-state";

function same(a: string, b: string) {
    const x = Buffer.from(a);
    const y = Buffer.from(b);
    return x.length === y.length && timingSafeEqual(x, y);
}

/** Google redirects here after the consent screen. */
export async function GET(request: Request) {
    const url = new URL(request.url);

    const jar = await cookies();
    const cookie = jar.get(STATE_COOKIE)?.value ?? "";
    jar.delete({ name: STATE_COOKIE, path: "/api/gmail" });

    // Cookie: "<userId>.<state>.<radar|settings|dashboard>"
    const from = cookie.match(/\.(settings|radar|dashboard)$/)?.[1] ?? "radar";
    const stored = cookie.replace(/\.(settings|radar|dashboard)$/, "");
    const back = (status: string) =>
        NextResponse.redirect(new URL(returnPath(from, "gmail", status), request.url));

    const session = await getValidSession();
    if (!session?.user?.id) return NextResponse.redirect(new URL("/login?callbackUrl=/radar", request.url));

    const state = url.searchParams.get("state") ?? "";
    if (!stored || !same(stored, `${session.user.id}.${state}`)) return back("expired");
    if (url.searchParams.get("error")) return back("denied");

    const code = url.searchParams.get("code");
    if (!code) return back("denied");

    try {
        const origin = appOrigin(url.origin);
        const { accessToken, refreshToken } = await exchangeCode(code, origin);
        const profile = await gmailGet<{ emailAddress?: string }>(accessToken, "profile");
        await saveConnection(session.user.id, profile.emailAddress ?? "", refreshToken);
        return back("connected");
    } catch (error) {
        console.error("[gmail] connect failed:", error instanceof GmailAccessError ? error.message : error);
        return back("failed");
    }
}
