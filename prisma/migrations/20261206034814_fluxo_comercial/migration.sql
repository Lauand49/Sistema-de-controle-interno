-- CreateEnum
CREATE TYPE "StageType" AS ENUM ('REUNIAO_MARCADA', 'RD', 'RP', 'GANHO', 'PERDIDO', 'OUTRA', 'NAO_CLASSIFICADA');

-- AlterTable
ALTER TABLE "Phase" ADD COLUMN     "stageType" "StageType" NOT NULL DEFAULT 'NAO_CLASSIFICADA';

-- AlterTable
ALTER TABLE "Card" ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "createdDirectlyInRp" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "finalNegotiatedValue" DECIMAL(12,2),
ADD COLUMN     "originalProposalValue" DECIMAL(12,2);

-- CreateTable
CREATE TABLE "CardMeeting" (
    "id" TEXT NOT NULL,
    "cardId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "scheduledAt" TIMESTAMP(3),
    "heldAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdById" TEXT,
    "createdByName" TEXT NOT NULL,
    "hiddenAt" TIMESTAMP(3),
    "hiddenById" TEXT,
    "hiddenByName" TEXT,
    "hiddenReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CardMeeting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CardDocumentAttachment" (
    "id" TEXT NOT NULL,
    "cardId" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "meetingId" TEXT,
    "version" INTEGER NOT NULL,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "uploadedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CardDocumentAttachment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CardProjectPlan" (
    "id" TEXT NOT NULL,
    "cardId" TEXT NOT NULL,
    "generalDueDate" TIMESTAMP(3),
    "confirmed" BOOLEAN NOT NULL DEFAULT false,
    "confirmedById" TEXT,
    "confirmedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CardProjectPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CardProjectPlanUnit" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "plannedSize" INTEGER,
    "dueDate" TIMESTAMP(3),
    "source" TEXT NOT NULL DEFAULT 'MANUAL',

    CONSTRAINT "CardProjectPlanUnit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CommercialEvent" (
    "id" TEXT NOT NULL,
    "cardId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actorId" TEXT,
    "actorNameSnapshot" TEXT NOT NULL,
    "fromPhaseId" TEXT,
    "toPhaseId" TEXT,
    "valueBefore" DECIMAL(12,2),
    "valueAfter" DECIMAL(12,2),
    "justification" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CommercialEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CardMeeting_cardId_type_heldAt_idx" ON "CardMeeting"("cardId", "type", "heldAt");

-- CreateIndex
CREATE INDEX "CardMeeting_cardId_hiddenAt_idx" ON "CardMeeting"("cardId", "hiddenAt");

-- CreateIndex
CREATE UNIQUE INDEX "CardDocumentAttachment_meetingId_key" ON "CardDocumentAttachment"("meetingId");

-- CreateIndex
CREATE INDEX "CardDocumentAttachment_cardId_purpose_createdAt_idx" ON "CardDocumentAttachment"("cardId", "purpose", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CardDocumentAttachment_cardId_purpose_version_key" ON "CardDocumentAttachment"("cardId", "purpose", "version");

-- CreateIndex
CREATE UNIQUE INDEX "CardProjectPlan_cardId_key" ON "CardProjectPlan"("cardId");

-- CreateIndex
CREATE INDEX "CardProjectPlanUnit_planId_order_idx" ON "CardProjectPlanUnit"("planId", "order");

-- CreateIndex
CREATE UNIQUE INDEX "CardProjectPlanUnit_planId_unitId_key" ON "CardProjectPlanUnit"("planId", "unitId");

-- CreateIndex
CREATE INDEX "CommercialEvent_cardId_occurredAt_idx" ON "CommercialEvent"("cardId", "occurredAt");

-- CreateIndex
CREATE INDEX "CommercialEvent_type_occurredAt_idx" ON "CommercialEvent"("type", "occurredAt");

-- AddForeignKey
ALTER TABLE "CardMeeting" ADD CONSTRAINT "CardMeeting_cardId_fkey" FOREIGN KEY ("cardId") REFERENCES "Card"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardMeeting" ADD CONSTRAINT "CardMeeting_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardMeeting" ADD CONSTRAINT "CardMeeting_hiddenById_fkey" FOREIGN KEY ("hiddenById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardDocumentAttachment" ADD CONSTRAINT "CardDocumentAttachment_cardId_fkey" FOREIGN KEY ("cardId") REFERENCES "Card"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardDocumentAttachment" ADD CONSTRAINT "CardDocumentAttachment_meetingId_fkey" FOREIGN KEY ("meetingId") REFERENCES "CardMeeting"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardDocumentAttachment" ADD CONSTRAINT "CardDocumentAttachment_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardProjectPlan" ADD CONSTRAINT "CardProjectPlan_cardId_fkey" FOREIGN KEY ("cardId") REFERENCES "Card"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardProjectPlan" ADD CONSTRAINT "CardProjectPlan_confirmedById_fkey" FOREIGN KEY ("confirmedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardProjectPlanUnit" ADD CONSTRAINT "CardProjectPlanUnit_planId_fkey" FOREIGN KEY ("planId") REFERENCES "CardProjectPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardProjectPlanUnit" ADD CONSTRAINT "CardProjectPlanUnit_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "Unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommercialEvent" ADD CONSTRAINT "CommercialEvent_cardId_fkey" FOREIGN KEY ("cardId") REFERENCES "Card"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommercialEvent" ADD CONSTRAINT "CommercialEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Prisma does not represent partial indexes or CHECK constraints in the schema.
CREATE UNIQUE INDEX "Phase_unique_stage_type_per_pipe"
  ON "Phase"("pipeId", "stageType")
  WHERE "stageType" IN ('REUNIAO_MARCADA', 'RD', 'RP', 'GANHO', 'PERDIDO');

ALTER TABLE "Phase"
  ADD CONSTRAINT "Phase_won_lost_must_be_final"
  CHECK ("stageType" NOT IN ('GANHO', 'PERDIDO') OR "isFinal" = true);

ALTER TABLE "CardDocumentAttachment"
  ADD CONSTRAINT "CardDocumentAttachment_purpose_meeting"
  CHECK (("purpose" = 'DIAGNOSTICO' AND "meetingId" IS NOT NULL) OR ("purpose" = 'PROPOSTA' AND "meetingId" IS NULL));
