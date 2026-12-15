/** One email from a connected mailbox, reduced to what the status rules need. */
export type InboxEmail = {
    /** The email's Message-ID (same in every inbox it reached), or a provider id. */
    key: string;
    accountEmail: string;
    fromName: string;
    fromAddress: string;
    subject: string;
    /** Plain text of the message, without quoted earlier messages. */
    text: string;
    receivedAt: Date;
};

export type StatusKind = "applied" | "interview" | "rejected" | "offer";

export type Classification = {
    kind: StatusKind;
    /** The sentence that gave it away, shown to the user. */
    evidence: string;
};

export type InterviewHint = {
    /** Interview day (stored like the interview form does: noon UTC of that date). */
    date: Date | null;
    /** "14:00" */
    time: string | null;
    type: "Phone" | "Video" | "On-site" | null;
};
