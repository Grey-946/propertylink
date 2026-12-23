-- AlterEnum
ALTER TYPE "VerificationStatus" ADD VALUE 'REQUEST_CHANGES';

-- AlterTable
ALTER TABLE "Verification" ADD COLUMN "adminNote" TEXT;
