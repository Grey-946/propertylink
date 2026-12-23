-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "VerificationStatus" ADD VALUE 'NOT_SUBMITTED';
ALTER TYPE "VerificationStatus" ADD VALUE 'UNDER_REVIEW';
ALTER TYPE "VerificationStatus" ADD VALUE 'RESUBMISSION_REQUIRED';

-- AlterTable
ALTER TABLE "Verification" ADD COLUMN     "legalCheckStatus" "VerificationStatus" NOT NULL DEFAULT 'NOT_SUBMITTED',
ADD COLUMN     "licenseCheckStatus" "VerificationStatus" NOT NULL DEFAULT 'NOT_SUBMITTED',
ADD COLUMN     "nidaCheckStatus" "VerificationStatus" NOT NULL DEFAULT 'NOT_SUBMITTED',
ALTER COLUMN "status" SET DEFAULT 'NOT_SUBMITTED';

-- CreateTable
CREATE TABLE "VerificationHistory" (
    "id" TEXT NOT NULL,
    "verificationId" TEXT NOT NULL,
    "previousStatus" "VerificationStatus",
    "newStatus" "VerificationStatus" NOT NULL,
    "previousNidaCheckStatus" "VerificationStatus",
    "newNidaCheckStatus" "VerificationStatus" NOT NULL,
    "previousLicenseCheckStatus" "VerificationStatus",
    "newLicenseCheckStatus" "VerificationStatus" NOT NULL,
    "previousLegalCheckStatus" "VerificationStatus",
    "newLegalCheckStatus" "VerificationStatus" NOT NULL,
    "changedBy" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VerificationHistory_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "VerificationHistory" ADD CONSTRAINT "VerificationHistory_verificationId_fkey" FOREIGN KEY ("verificationId") REFERENCES "Verification"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VerificationHistory" ADD CONSTRAINT "VerificationHistory_changedBy_fkey" FOREIGN KEY ("changedBy") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
