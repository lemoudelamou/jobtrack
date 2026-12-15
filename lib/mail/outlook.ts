import { MailAccessError } from "./errors";

/*
 * Outlook / Hotmail / outlook.de via Microsoft's sign-in (Microsoft identity
 * platform) and Microsoft Graph, read-only (Mail.Read).
 *
 * Needs an app registration in the Azure portal ("personal Microsoft accounts
 * and any organisation"), redirect URI <app>/api/outlook/callback, and
 * MICROSOFT_CLIENT_ID / MICROSOFT_CLIENT_SECRET in the environment.
 */

const AUTHORITY = "https://login.microsoftonline.com/common/oauth2/v2.0";
export const OUTLOOK_SCOPES = "openid email offline_access User.Read Mail.Read";
const TIMEOUT_MS = 15_000;

export class OutlookError extends MailAccessError {}

export function configured() {
    return Boolean(process.env.MICROSOFT_CLIENT_ID && process.env.MICROSOFT_CLIENT_SECRET);
}

export function redirectUri(origin: string) {
    return `${origin}/api/outlook/callback`;
}

export function authUrl(state: string, origin: string) {
    const params = new URLSearchParams({
        client_id: process.env.MICROSOFT_CLIENT_ID ?? "",
        redirect_uri: redirectUri(origin),
        response_type: "code",
        response_mode: "query",
        scope: OUTLOOK_SCOPES,
        prompt: "select_account",
        state,
    });
    return `${AUTHORITY}/authorize?${params}`;
}

type TokenResponse = { access_token?: string; refresh_token?: string; scope?: string; error?: string; error_description?: string };

async function tokenRequest(body: Record<string, string>): Promise<TokenResponse> {
    const response = await fetch(`${AUTHORITY}/token`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
            client_id: process.env.MICROSOFT_CLIENT_ID ?? "",
            client_secret: process.env.MICROSOFT_CLIENT_SECRET ?? "",
            scope: OUTLOOK_SCOPES,
            ...body,
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
        cache: "no-store",
    });
    return (await response.json().catch(() => ({ error: "bad_response" }))) as TokenResponse;
}

export async function exchangeCode(code: string, origin: string) {
    const data = await tokenRequest({ code, grant_type: "authorization_code", redirect_uri: redirectUri(origin) });
    if (!data.access_token || !data.refresh_token) {
        if (data.error) console.error("[outlook] token exchange failed:", data.error, data.error_description?.slice(0, 200));
        throw new OutlookError("Microsoft didn't grant access.");
    }
    if (!/\bMail\.Read\b/i.test(data.scope ?? "")) throw new OutlookError("Read access to Outlook mail wasn't granted.");
    return { accessToken: data.access_token, refreshToken: data.refresh_token };
}

export async function refresh(refreshToken: string) {
    const data = await tokenRequest({ refresh_token: refreshToken, grant_type: "refresh_token" });
    if (!data.access_token) {
        throw new OutlookError(
            data.error === "invalid_grant"
                ? "Outlook access was removed or expired. Reconnect it in Settings → Connected apps."
                : "Couldn't refresh Outlook access. Try again later.",
        );
    }
    return { accessToken: data.access_token, refreshToken: data.refresh_token };
}

/** GET on Microsoft Graph. `path` is relative to /v1.0/me, or a full nextLink URL. */
export async function graphGet<T>(accessToken: string, path: string, textBodies = false): Promise<T> {
    const url = path.startsWith("https://") ? path : `https://graph.microsoft.com/v1.0/me${path}`;
    if (!url.startsWith("https://graph.microsoft.com/")) throw new OutlookError("Unexpected Graph address.");
    const response = await fetch(url, {
        headers: {
            Authorization: `Bearer ${accessToken}`,
            ...(textBodies ? { Prefer: 'outlook.body-content-type="text"' } : {}),
        },
        signal: AbortSignal.timeout(TIMEOUT_MS),
        cache: "no-store",
    });
    if (response.status === 401 || response.status === 403) {
        throw new OutlookError("Outlook refused access. Reconnect it in Settings → Connected apps.");
    }
    if (!response.ok) throw new OutlookError(`Outlook returned an error (${response.status}).`);
    return (await response.json()) as T;
}

export async function profileEmail(accessToken: string) {
    const me = await graphGet<{ mail?: string | null; userPrincipalName?: string }>(accessToken, "?$select=mail,userPrincipalName");
    return (me.mail || me.userPrincipalName || "").toLowerCase();
}
