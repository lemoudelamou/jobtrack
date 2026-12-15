/** Where to send the user after connecting a mailbox, with ?gmail=… / ?outlook=… for the message. */
export function returnPath(from: string, provider: "gmail" | "outlook", status: string) {
    if (from === "settings") return `/settings?${provider}=${status}#connected-apps`;
    if (from === "dashboard") return `/dashboard?${provider}=${status}`;
    return `/radar?${provider}=${status}`;
}
