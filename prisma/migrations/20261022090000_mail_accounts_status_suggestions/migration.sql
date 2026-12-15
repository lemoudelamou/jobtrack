-- Several mailboxes per user (Gmail and Outlook), and status suggestions from company emails.

-- CreateTable
CREATE TABLE "MailAccount" (
    "id" SERIAL NOT NULL,
    "userId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "refreshToken" TEXT NOT NULL,
    "lastSyncAt" TIMESTAMP(3),
    "lastError" TEXT,
    "inboxSyncAt" TIMESTAMP(3),
    "inboxError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MailAccount_pkey" PRIMARY KEY ("id")
);

-- Keep existing Gmail connections (the encrypted token is copied as is).
INSERT INTO "MailAccount" ("userId", "provider", "email", "refreshToken", "lastSyncAt", "lastError", "createdAt", "updatedAt")
SELECT "userId", 'gmail', "email", "refreshToken", "lastSyncAt", "lastError", "createdAt", "updatedAt"
FROM "GmailConnection";

DROP TABLE "GmailConnection";

-- CreateTable
CREATE TABLE "StatusSuggestion" (
    "id" SERIAL NOT NULL,
    "userId" TEXT NOT NULL,
    "jobId" INTEGER,
    "messageKey" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "accountEmail" TEXT NOT NULL,
    "fromName" TEXT NOT NULL,
    "fromAddress" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "snippet" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL,
    "interviewAt" TIMESTAMP(3),
    "interviewTime" TEXT,
    "interviewType" TEXT,
    "matchScore" INTEGER NOT NULL DEFAULT 0,
    "companyGuess" TEXT NOT NULL DEFAULT '',
    "positionGuess" TEXT NOT NULL DEFAULT '',
    "appliedAt" TIMESTAMP(3),
    "state" TEXT NOT NULL DEFAULT 'pending',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StatusSuggestion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MailAccount_userId_provider_email_key" ON "MailAccount"("userId", "provider", "email");
CREATE INDEX "MailAccount_userId_idx" ON "MailAccount"("userId");
CREATE UNIQUE INDEX "StatusSuggestion_userId_messageKey_key" ON "StatusSuggestion"("userId", "messageKey");
CREATE INDEX "StatusSuggestion_userId_state_idx" ON "StatusSuggestion"("userId", "state");

-- AddForeignKey
ALTER TABLE "MailAccount" ADD CONSTRAINT "MailAccount_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StatusSuggestion" ADD CONSTRAINT "StatusSuggestion_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StatusSuggestion" ADD CONSTRAINT "StatusSuggestion_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;
