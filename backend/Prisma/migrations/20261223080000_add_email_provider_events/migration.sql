-- CreateTable
CREATE TABLE "EmailProviderEvent" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "providerEventId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "recipientHash" TEXT NOT NULL,
    "smtpMessageId" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmailProviderEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EmailProviderEvent_provider_providerEventId_key" ON "EmailProviderEvent"("provider", "providerEventId");

-- CreateIndex
CREATE INDEX "EmailProviderEvent_eventType_occurredAt_idx" ON "EmailProviderEvent"("eventType", "occurredAt");

-- CreateIndex
CREATE INDEX "EmailProviderEvent_recipientHash_occurredAt_idx" ON "EmailProviderEvent"("recipientHash", "occurredAt");
