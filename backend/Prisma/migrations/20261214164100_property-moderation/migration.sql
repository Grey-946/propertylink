-- CreateEnum
CREATE TYPE "PropertyStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- AlterTable
ALTER TABLE "Property" ADD COLUMN "status" "PropertyStatus" NOT NULL DEFAULT 'PENDING';

-- CreateIndex
CREATE INDEX "Property_status_idx" ON "Property"("status");
