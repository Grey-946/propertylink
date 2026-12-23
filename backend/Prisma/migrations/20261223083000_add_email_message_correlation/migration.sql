-- AlterTable
ALTER TABLE "EmailOutbox" ADD COLUMN "deliveryAttemptToken" TEXT,
ALTER TABLE "EmailOutbox" ADD COLUMN "recipientEmailHash" TEXT,
ALTER TABLE "EmailOutbox" ADD COLUMN "smtpMessageId" TEXT,
ALTER TABLE "EmailOutbox" ADD COLUMN "submittedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "EmailProviderEvent" ADD COLUMN "deliveryAttemptToken" TEXT,
ALTER TABLE "EmailProviderEvent" ADD COLUMN "bounceType" TEXT,
ALTER TABLE "EmailProviderEvent" ADD COLUMN "reconciledAt" TIMESTAMP(3),
ALTER TABLE "EmailProviderEvent" ADD COLUMN "reconciliationStatus" TEXT NOT NULL DEFAULT 'PENDING';

-- CreateIndex
CREATE UNIQUE INDEX "EmailOutbox_deliveryAttemptToken_key" ON "EmailOutbox"("deliveryAttemptToken");

-- CreateIndex
CREATE INDEX "EmailOutbox_deliveryAttemptToken_createdAt_idx" ON "EmailOutbox"("deliveryAttemptToken", "createdAt");

-- CreateIndex
CREATE INDEX "EmailProviderEvent_deliveryAttemptToken_occurredAt_idx" ON "EmailProviderEvent"("deliveryAttemptToken", "occurredAt");
