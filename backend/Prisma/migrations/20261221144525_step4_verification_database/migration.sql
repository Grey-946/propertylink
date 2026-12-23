-- CreateEnum
CREATE TYPE "IdentityCheckStatus" AS ENUM ('NOT_CHECKED', 'PENDING', 'VERIFIED', 'FAILED');

-- CreateEnum
CREATE TYPE "VerificationDocumentType" AS ENUM ('NIDA', 'DRIVING_LICENSE', 'PROFILE_PHOTO', 'SELFIE');

-- AlterTable
ALTER TABLE "Verification" ADD COLUMN     "nidaStatus" "IdentityCheckStatus" NOT NULL DEFAULT 'NOT_CHECKED',
ADD COLUMN     "licenseStatus" "IdentityCheckStatus" NOT NULL DEFAULT 'NOT_CHECKED',
ADD COLUMN     "reviewedById" TEXT,
ADD COLUMN     "reviewedAt" TIMESTAMP(3),
ADD COLUMN     "rejectionReason" TEXT,
ADD COLUMN     "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "VerificationHistory" ADD COLUMN     "performedById" TEXT,
ADD COLUMN     "reason" TEXT;

-- CreateTable
CREATE TABLE "VerificationDocument" (
    "id" TEXT NOT NULL,
    "verificationId" TEXT NOT NULL,
    "documentType" "VerificationDocumentType" NOT NULL,
    "storageKey" TEXT NOT NULL,
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VerificationDocument_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "VerificationDocument_storageKey_key" ON "VerificationDocument"("storageKey");

-- CreateIndex
CREATE INDEX "VerificationDocument_verificationId_idx" ON "VerificationDocument"("verificationId");

-- CreateIndex
CREATE INDEX "Verification_status_idx" ON "Verification"("status");

-- CreateIndex
CREATE INDEX "Verification_nidaStatus_idx" ON "Verification"("nidaStatus");

-- CreateIndex
CREATE INDEX "Verification_licenseStatus_idx" ON "Verification"("licenseStatus");

-- AddForeignKey
ALTER TABLE "Verification" ADD CONSTRAINT "Verification_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VerificationHistory" ADD CONSTRAINT "VerificationHistory_performedById_fkey" FOREIGN KEY ("performedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VerificationDocument" ADD CONSTRAINT "VerificationDocument_verificationId_fkey" FOREIGN KEY ("verificationId") REFERENCES "Verification"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
