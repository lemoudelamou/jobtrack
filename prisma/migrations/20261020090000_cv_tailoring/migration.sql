-- "Tailor my CV for this job": saved AI suggestions per application.
-- CreateTable
CREATE TABLE "JobCvTailoring" (
    "id" SERIAL NOT NULL,
    "jobId" INTEGER NOT NULL,
    "data" TEXT NOT NULL,
    "jobHash" TEXT NOT NULL,
    "resumeAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JobCvTailoring_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "JobCvTailoring_jobId_key" ON "JobCvTailoring"("jobId");

-- AddForeignKey
ALTER TABLE "JobCvTailoring" ADD CONSTRAINT "JobCvTailoring_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;
