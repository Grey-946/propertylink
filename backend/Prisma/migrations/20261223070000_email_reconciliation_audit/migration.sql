-- CreateTable
CREATE TABLE "EmailReconciliationAudit" (
    "id" TEXT NOT NULL,
    "emailOutboxId" TEXT NOT NULL,
    "administratorId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "previousStatus" "EmailDeliveryStatus" NOT NULL,
    "newStatus" "EmailDeliveryStatus" NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmailReconciliationAudit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EmailReconciliationAudit_emailOutboxId_createdAt_idx" ON "EmailReconciliationAudit"("emailOutboxId", "createdAt");

-- CreateIndex
CREATE INDEX "EmailReconciliationAudit_administratorId_createdAt_idx" ON "EmailReconciliationAudit"("administratorId", "createdAt");
