import { timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { getValidSession } from "@/lib/auth/session";
import { appOrigin, saveAccount } from "@/lib/mail/accounts";
import { MailAccessError } from "@/lib/mail/errors";
import { exchangeCode, profileEmail } from "@/lib/mail/outlook";
import { returnPath } from "@/lib/mail/return-path";

const STATE_COOKIE = "jt-outlook-state";

function same(a: string, b: string) {
    const x = Buffer.from(a);
    const y = Buffer.from(b);
    return x.length === y.length && timingSafeEqual(x, y);
}

/** Microsoft redirects here after sign-in and consent. */
export async function GET(request: Request) {
    const url = new URL(request.url);

    const jar = await cookies();
    const cookie = jar.get(STATE_COOKIE)?.value ?? "";
    jar.delete({ name: STATE_COOKIE, path: "/api/outlook" });

    // Cookie: "<userId>.<state>.<settings|radar|dashboard>"
    const from = cookie.match(/\.(settings|radar|dashboard)$/)?.[1] ?? "settings";
    const stored = cookie.replace(/\.(settings|radar|dashboard)$/, "");
    const back = (status: string) => NextResponse.redirect(new URL(returnPath(from, "outlook", status), request.url));

    const session = await getValidSession();
    if (!session?.user?.id) return NextResponse.redirect(new URL("/login?callbackUrl=/settings", request.url));

    const state = url.searchParams.get("state") ?? "";
    if (!stored || !same(stored, `${session.user.id}.${state}`)) return back("expired");
    if (url.searchParams.get("error")) return back("denied");

    const code = url.searchParams.get("code");
    if (!code) return back("denied");

    try {
        const { accessToken, refreshToken } = await exchangeCode(code, appOrigin(url.origin));
        const email = await profileEmail(accessToken);
        if (!email) return back("failed");
        await saveAccount(session.user.id, "outlook", email, refreshToken);
        return back("connected");
    } catch (error) {
        console.error("[outlook] connect failed:", error instanceof MailAccessError ? error.message : error);
        return back("failed");
    }
}
