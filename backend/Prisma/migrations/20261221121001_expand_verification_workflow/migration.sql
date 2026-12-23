-- DropForeignKey
ALTER TABLE "Verification" DROP CONSTRAINT "Verification_reviewedById_fkey";

-- DropForeignKey
ALTER TABLE "VerificationHistory" DROP CONSTRAINT "VerificationHistory_changedBy_fkey";

-- AlterTable
ALTER TABLE "Verification" ALTER COLUMN "status" SET DEFAULT 'PENDING',
ALTER COLUMN "updatedAt" DROP DEFAULT;

-- CreateIndex
CREATE INDEX "VerificationHistory_verificationId_createdAt_idx" ON "VerificationHistory"("verificationId", "createdAt");
