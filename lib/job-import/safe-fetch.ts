import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

/*
 * Server-side fetch of a user-supplied URL.
 *
 * Because the server fetches whatever link a user pastes, it must not be
 * usable to reach internal services (SSRF). Every hop - including each
 * redirect - is checked: http(s) only, default ports only, and the host
 * must resolve exclusively to public IP addresses.
 */

const MAX_REDIRECTS = 4;
const TIMEOUT_MS = 8_000;
const MAX_BYTES = 1_500_000;

export class FetchBlockedError extends Error {}

function ipv4ToInt(ip: string) {
    return ip.split(".").reduce((acc, part) => (acc << 8) + Number(part), 0) >>> 0;
}

function inV4Range(ip: string, cidr: string) {
    const [base, bits] = cidr.split("/");
    const mask = Number(bits) === 0 ? 0 : (~0 << (32 - Number(bits))) >>> 0;
    return (ipv4ToInt(ip) & mask) === (ipv4ToInt(base) & mask);
}

const BLOCKED_V4 = [
    "0.0.0.0/8",
    "10.0.0.0/8",
    "100.64.0.0/10",
    "127.0.0.0/8",
    "169.254.0.0/16",
    "172.16.0.0/12",
    "192.0.0.0/24",
    "192.0.2.0/24",
    "192.168.0.0/16",
    "198.18.0.0/15",
    "198.51.100.0/24",
    "203.0.113.0/24",
    "224.0.0.0/4",
    "240.0.0.0/4",
];

export function isPublicAddress(ip: string) {
    const version = isIP(ip);

    if (version === 4) {
        return !BLOCKED_V4.some((cidr) => inV4Range(ip, cidr));
    }

    if (version === 6) {
        const lower = ip.toLowerCase();

        // IPv4-mapped (::ffff:a.b.c.d)
        const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
        if (mapped) return isPublicAddress(mapped[1]);

        if (lower === "::" || lower === "::1") return false;
        if (/^f[cd]/.test(lower)) return false; // unique local fc00::/7
        if (/^fe[89ab]/.test(lower)) return false; // link-local fe80::/10
        if (/^ff/.test(lower)) return false; // multicast
        if (lower.startsWith("64:ff9b:") || lower.startsWith("2001:db8")) return false;

        return true;
    }

    return false;
}

async function assertPublicUrl(url: URL) {
    if (url.protocol !== "https:" && url.protocol !== "http:") {
        throw new FetchBlockedError("Only http and https links can be imported.");
    }

    if (url.username || url.password) {
        throw new FetchBlockedError("Links with embedded credentials can't be imported.");
    }

    if (url.port && url.port !== "80" && url.port !== "443") {
        throw new FetchBlockedError("That link uses an unusual port and can't be imported.");
    }

    const host = url.hostname.replace(/^\[|\]$/g, "");

    if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
        throw new FetchBlockedError("That link points to a private address.");
    }

    const addresses = isIP(host)
        ? [{ address: host }]
        : await lookup(host, { all: true, verbatim: true }).catch(() => {
            throw new FetchBlockedError("That website couldn't be found. Check the link.");
        });

    if (addresses.length === 0 || addresses.some((entry) => !isPublicAddress(entry.address))) {
        throw new FetchBlockedError("That link points to a private address.");
    }
}

export type FetchedPage = {
    url: string;
    status: number;
    contentType: string;
    body: string;
};

async function readCapped(response: Response) {
    const reader = response.body?.getReader();
    if (!reader) return "";

    const chunks: Uint8Array[] = [];
    let total = 0;

    while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        total += value.byteLength;
        if (total > MAX_BYTES) {
            await reader.cancel();
            break;
        }

        chunks.push(value);
    }

    return new TextDecoder("utf-8", { fatal: false }).decode(Buffer.concat(chunks));
}

export async function safeFetch(
    input: string,
    { accept = "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8" } = {},
): Promise<FetchedPage> {
    let url = new URL(input);

    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
        await assertPublicUrl(url);

        const response = await fetch(url, {
            redirect: "manual",
            signal: AbortSignal.timeout(TIMEOUT_MS),
            headers: {
                "User-Agent": "Mozilla/5.0 (compatible; JobTrack/1.0; job-link import)",
                Accept: accept,
                "Accept-Language": "en,fr;q=0.8,*;q=0.5",
            },
        });

        if (response.status >= 300 && response.status < 400) {
            const location = response.headers.get("location");
            if (!location) break;
            url = new URL(location, url);
            continue;
        }

        return {
            url: url.toString(),
            status: response.status,
            contentType: response.headers.get("content-type") ?? "",
            body: await readCapped(response),
        };
    }

    throw new FetchBlockedError("That link redirects too many times.");
}

export async function safeFetchJson<T>(input: string): Promise<T | null> {
    const page = await safeFetch(input, { accept: "application/json" });
    if (page.status !== 200) return null;

    try {
        return JSON.parse(page.body) as T;
    } catch {
        return null;
    }
}
