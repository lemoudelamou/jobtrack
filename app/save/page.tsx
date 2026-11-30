import type { Metadata } from "next";

import SaveJob from "./SaveJob";

export const metadata: Metadata = { title: "Save to JobTrack" };

/*
 * Opened by the "Save to JobTrack" browser button in a small window. Not
 * behind the sign-in redirect on purpose: the job data lives in the URL
 * fragment, which a redirect to /login would lose, so the page handles
 * signing in itself and keeps the data until you're back.
 */
export default function SavePage() {
    return <SaveJob />;
}
