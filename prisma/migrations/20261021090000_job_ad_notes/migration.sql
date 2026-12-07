-- CreateTable
CREATE TABLE "JobAdNotes" (
    "id" SERIAL NOT NULL,
    "jobId" INTEGER NOT NULL,
    "data" TEXT NOT NULL,
    "adHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JobAdNotes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "JobAdNotes_jobId_key" ON "JobAdNotes"("jobId");

-- AddForeignKey
ALTER TABLE "JobAdNotes" ADD CONSTRAINT "JobAdNotes_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;
