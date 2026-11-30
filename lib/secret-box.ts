import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/*
 * Small authenticated encryption (AES-256-GCM) for secrets we must store,
 * like the Gmail refresh token. The key is derived from AUTH_SECRET, so a
 * database leak alone doesn't expose the token.
 */

function key(purpose: string) {
    const secret = process.env.AUTH_SECRET;
    if (!secret) throw new Error("AUTH_SECRET is not set.");
    return createHash("sha256").update(`jobtrack:${purpose}:${secret}`).digest();
}

export function seal(plain: string, purpose: string) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key(purpose), iv);
    const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
    return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), body.toString("base64url")].join(".");
}

export function open(sealed: string, purpose: string) {
    const [version, iv, tag, body] = sealed.split(".");
    if (version !== "v1" || !iv || !tag || !body) throw new Error("Unknown secret format.");
    const decipher = createDecipheriv("aes-256-gcm", key(purpose), Buffer.from(iv, "base64url"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]).toString("utf8");
}
