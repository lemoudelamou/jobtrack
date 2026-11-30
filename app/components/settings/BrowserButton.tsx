"use client";

import { useEffect, useRef, useState } from "react";
import { BookmarkPlus } from "lucide-react";

import { buildBookmarklet } from "@/lib/bookmarklet";

const SITES = ["StepStone", "Indeed", "LinkedIn", "XING", "company career pages"];

/**
 * The draggable "Save to JobTrack" bookmarklet. React refuses javascript:
 * URLs in JSX, so the href is set on the element after mount.
 */
export default function BrowserButton() {
    const linkRef = useRef<HTMLAnchorElement>(null);
    const [clicked, setClicked] = useState(false);

    useEffect(() => {
        linkRef.current?.setAttribute("href", buildBookmarklet(window.location.origin));
    }, []);

    return (
        <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-4">
                <a
                    ref={linkRef}
                    href="#"
                    draggable
                    onClick={(e) => {
                        e.preventDefault();
                        setClicked(true);
                    }}
                    title="Drag me to your bookmarks bar"
                    className="inline-flex cursor-grab items-center gap-2 rounded-full bg-btn px-5 py-2.5 text-sm font-bold text-btn-fg shadow-[0_10px_32px_-10px_rgba(var(--accent-rgb),0.8)] active:cursor-grabbing"
                >
                    <BookmarkPlus className="h-4 w-4" aria-hidden="true" />
                    Save to JobTrack
                </a>
                <p className="text-sm text-muted">
                    {clicked ? (
                        <span className="font-semibold text-interview-ink">Drag it to your bookmarks bar instead of clicking it here.</span>
                    ) : (
                        "Drag this button to your bookmarks bar."
                    )}
                </p>
            </div>

            <ol className="space-y-2 text-sm leading-6 text-ink-2">
                <li>
                    <span className="font-semibold text-ink">1.</span> Show your bookmarks bar if it&apos;s hidden:{" "}
                    <kbd className="rounded border border-[var(--glass-line)] px-1.5 text-xs">⌘ ⇧ B</kbd> on Mac,{" "}
                    <kbd className="rounded border border-[var(--glass-line)] px-1.5 text-xs">Ctrl ⇧ B</kbd> on Windows.
                </li>
                <li>
                    <span className="font-semibold text-ink">2.</span> Drag the button above onto it.
                </li>
                <li>
                    <span className="font-semibold text-ink">3.</span> On any job ad, click it. A small JobTrack window opens
                    with the job filled in; check it and save.
                </li>
            </ol>

            <p className="text-xs leading-5 text-muted">
                Works on {SITES.join(", ")}. It reads only the page you&apos;re on, and nothing is saved until you press
                Save. If the description is missing, select the ad text on the page before clicking.
            </p>
        </div>
    );
}
