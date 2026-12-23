-- AlterTable
ALTER TABLE "VerificationDocument" ADD CONSTRAINT "VerificationDocument_verificationId_documentType_key" UNIQUE ("verificationId", "documentType");
