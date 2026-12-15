import { MailAccessError } from "./errors";

/*
 * Google side of a Gmail connection: the same OAuth client as "Sign in with
 * Google", asking only for read access to Gmail. The redirect URI
 * (/api/gmail/callback) is the one registered in Google Cloud.
 */

export const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
const TIMEOUT_MS = 15_000;

export class GoogleError extends MailAccessError {}

export function configured() {
    return Boolean(process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET);
}

export function redirectUri(origin: string) {
    return `${origin}/api/gmail/callback`;
}

export function authUrl(state: string, origin: string, loginHint?: string) {
    const params = new URLSearchParams({
        client_id: process.env.AUTH_GOOGLE_ID ?? "",
        redirect_uri: redirectUri(origin),
        response_type: "code",
        scope: GMAIL_SCOPE,
        access_type: "offline",
        // select_account: so a second Gmail account can be picked.
        prompt: "consent select_account",
        state,
    });
    if (loginHint) params.set("login_hint", loginHint);
    return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

type TokenResponse = { access_token?: string; refresh_token?: string; scope?: string; error?: string };

async function tokenRequest(body: Record<string, string>): Promise<TokenResponse> {
    const response = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
            client_id: process.env.AUTH_GOOGLE_ID ?? "",
            client_secret: process.env.AUTH_GOOGLE_SECRET ?? "",
            ...body,
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
        cache: "no-store",
    });
    return (await response.json().catch(() => ({ error: "bad_response" }))) as TokenResponse;
}

export async function exchangeCode(code: string, origin: string) {
    const data = await tokenRequest({ code, grant_type: "authorization_code", redirect_uri: redirectUri(origin) });
    if (!data.access_token || !data.refresh_token) throw new GoogleError("Google didn't grant access.");
    if (!data.scope?.split(" ").includes(GMAIL_SCOPE)) throw new GoogleError("Read access to Gmail wasn't granted.");
    return { accessToken: data.access_token, refreshToken: data.refresh_token };
}

export async function refresh(refreshToken: string) {
    const data = await tokenRequest({ refresh_token: refreshToken, grant_type: "refresh_token" });
    if (!data.access_token) {
        throw new GoogleError(
            data.error === "invalid_grant"
                ? "Gmail access was removed or expired. Reconnect it in Settings → Connected apps."
                : "Couldn't refresh Gmail access. Try again later.",
        );
    }
    return data.access_token;
}

export async function revoke(token: string) {
    await fetch("https://oauth2.googleapis.com/revoke", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ token }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
    });
}

export async function gmailGet<T>(accessToken: string, path: string): Promise<T> {
    const response = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/${path}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(TIMEOUT_MS),
        cache: "no-store",
    });
    if (response.status === 401 || response.status === 403) {
        throw new GoogleError("Gmail refused access. Reconnect it in Settings → Connected apps.");
    }
    if (!response.ok) throw new GoogleError(`Gmail returned an error (${response.status}).`);
    return (await response.json()) as T;
}
