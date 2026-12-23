-- AlterEnum
ALTER TYPE "EmailDeliveryStatus" ADD VALUE 'SKIPPED';
ALTER TYPE "EmailDeliveryStatus" ADD VALUE 'NEEDS_REVIEW';

-- AlterTable
ALTER TABLE "EmailOutbox" ADD COLUMN "claimToken" TEXT;
