/*
 * One stable URL per job ad, so the same posting saved from a search page,
 * a detail page or an alert email is recognised as the same job.
 */
export function canonicalJobUrl(raw: string): string | null {
    let url: URL;
    try {
        url = new URL(raw.trim());
    } catch {
        return null;
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;

    const host = url.hostname.replace(/^www\./, "");

    // LinkedIn: /jobs/view/123, /comm/jobs/view/123, or ?currentJobId=123
    if (host.endsWith("linkedin.com")) {
        const id = url.pathname.match(/\/jobs\/view\/(?:[^/]*-)?(\d{6,})/)?.[1] ?? url.searchParams.get("currentJobId");
        if (id && /^\d+$/.test(id)) return `https://www.linkedin.com/jobs/view/${id}/`;
    }

    // Indeed: viewjob?jk=, rc/clk?jk=, or a search page with ?vjk=
    if (host.includes("indeed.")) {
        const jk = url.searchParams.get("jk") ?? url.searchParams.get("vjk");
        if (jk && /^[a-z0-9]+$/i.test(jk)) return `https://${url.hostname}/viewjob?jk=${jk}`;
    }

    // XING: /jobs/<slug-id>
    if (host.endsWith("xing.com")) {
        const slug = url.pathname.match(/\/jobs\/([^/?#]+)/)?.[1];
        if (slug) return `https://www.xing.com/jobs/${slug}`;
    }

    // Everything else (StepStone, company sites…): drop tracking and fragments.
    url.hash = "";
    for (const key of [...url.searchParams.keys()]) {
        if (/^(utm_|ref|trk|tracking|src|source|cid|sid|campaign|mc_|gclid|fbclid)/i.test(key)) url.searchParams.delete(key);
    }
    if (host.endsWith("stepstone.de")) url.search = "";
    return url.toString().replace(/\/$/, "");
}
