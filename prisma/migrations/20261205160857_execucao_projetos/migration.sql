-- CreateEnum
CREATE TYPE "ProjectStatus" AS ENUM ('AGUARDANDO_ALOCACAO', 'EM_ANDAMENTO', 'CONCLUIDO', 'CANCELADO');

-- CreateEnum
CREATE TYPE "ProjectStageStatus" AS ENUM ('PENDENTE', 'LIBERADA', 'INICIADA', 'CONCLUIDA');

-- CreateEnum
CREATE TYPE "DeadlineSuggestionStatus" AS ENUM ('PENDENTE', 'APROVADA', 'RECUSADA');

-- AlterTable
ALTER TABLE "Unit" ADD COLUMN     "reportsToRoleId" TEXT;

-- CreateTable
CREATE TABLE "OrgRole" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "reportsToId" TEXT,
    "globalRole" "GlobalRole",
    "isProjectAuthority" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrgRole_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrgRoleHolder" (
    "id" TEXT NOT NULL,
    "roleId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "grantedById" TEXT NOT NULL,
    "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "revokedById" TEXT,

    CONSTRAINT "OrgRoleHolder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UnitManagerAssignment" (
    "id" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "appointedById" TEXT,
    "appointedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UnitManagerAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ManagerDelegation" (
    "id" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "delegateId" TEXT NOT NULL,
    "grantedById" TEXT NOT NULL,
    "reason" TEXT,
    "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "revokedById" TEXT,

    CONSTRAINT "ManagerDelegation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Project" (
    "id" TEXT NOT NULL,
    "cardId" TEXT NOT NULL,
    "status" "ProjectStatus" NOT NULL DEFAULT 'AGUARDANDO_ALOCACAO',
    "generalDueDateOriginal" TIMESTAMP(3) NOT NULL,
    "generalDueDateCurrent" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),
    "completedById" TEXT,
    "completionNote" TEXT,
    "completionLink" TEXT,
    "completedValue" DECIMAL(12,2),
    "cancelledAt" TIMESTAMP(3),
    "cancelledById" TEXT,
    "cancelReason" TEXT,
    "cancelledByReversal" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Project_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectStage" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "status" "ProjectStageStatus" NOT NULL DEFAULT 'PENDENTE',
    "releasedAt" TIMESTAMP(3),
    "plannedSize" INTEGER NOT NULL,
    "actualSize" INTEGER,
    "dueDateOriginal" TIMESTAMP(3) NOT NULL,
    "dueDateCurrent" TIMESTAMP(3) NOT NULL,
    "deliverable" TEXT,
    "startedAt" TIMESTAMP(3),
    "startedById" TEXT,
    "completedAt" TIMESTAMP(3),
    "completedById" TEXT,
    "completionNote" TEXT,
    "completionLink" TEXT,
    "reopenedAt" TIMESTAMP(3),
    "reopenJustification" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProjectStage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectStageMember" (
    "id" TEXT NOT NULL,
    "stageId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectStageMember_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectDeadlineSuggestion" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "stageId" TEXT,
    "proposedDueDate" TIMESTAMP(3),
    "proposedDeliverable" TEXT,
    "reason" TEXT NOT NULL,
    "status" "DeadlineSuggestionStatus" NOT NULL DEFAULT 'PENDENTE',
    "suggestedById" TEXT NOT NULL,
    "decidedById" TEXT,
    "decisionReason" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectDeadlineSuggestion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClientPendency" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "stageId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedById" TEXT NOT NULL,
    "endedAt" TIMESTAMP(3),
    "endedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClientPendency_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectEvent" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "metadata" JSONB,
    "actorId" TEXT,
    "actorNameSnapshot" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT,
    "projectId" TEXT,
    "readAt" TIMESTAMP(3),
    "emailStatus" TEXT NOT NULL DEFAULT 'PENDENTE',
    "emailAttempts" INTEGER NOT NULL DEFAULT 0,
    "emailLastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OrgRole_code_key" ON "OrgRole"("code");

-- CreateIndex
CREATE INDEX "OrgRole_reportsToId_idx" ON "OrgRole"("reportsToId");

-- CreateIndex
CREATE INDEX "OrgRoleHolder_roleId_userId_idx" ON "OrgRoleHolder"("roleId", "userId");

-- CreateIndex
CREATE INDEX "OrgRoleHolder_userId_idx" ON "OrgRoleHolder"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "UnitManagerAssignment_unitId_key" ON "UnitManagerAssignment"("unitId");

-- CreateIndex
CREATE INDEX "UnitManagerAssignment_userId_idx" ON "UnitManagerAssignment"("userId");

-- CreateIndex
CREATE INDEX "ManagerDelegation_unitId_idx" ON "ManagerDelegation"("unitId");

-- CreateIndex
CREATE INDEX "ManagerDelegation_delegateId_idx" ON "ManagerDelegation"("delegateId");

-- CreateIndex
CREATE INDEX "Project_cardId_idx" ON "Project"("cardId");

-- CreateIndex
CREATE INDEX "Project_status_idx" ON "Project"("status");

-- CreateIndex
CREATE INDEX "ProjectStage_projectId_order_idx" ON "ProjectStage"("projectId", "order");

-- CreateIndex
CREATE INDEX "ProjectStage_unitId_idx" ON "ProjectStage"("unitId");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectStage_projectId_unitId_key" ON "ProjectStage"("projectId", "unitId");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectStageMember_stageId_userId_key" ON "ProjectStageMember"("stageId", "userId");

-- CreateIndex
CREATE INDEX "ProjectDeadlineSuggestion_projectId_idx" ON "ProjectDeadlineSuggestion"("projectId");

-- CreateIndex
CREATE INDEX "ProjectDeadlineSuggestion_stageId_idx" ON "ProjectDeadlineSuggestion"("stageId");

-- CreateIndex
CREATE INDEX "ClientPendency_projectId_idx" ON "ClientPendency"("projectId");

-- CreateIndex
CREATE INDEX "ClientPendency_stageId_idx" ON "ClientPendency"("stageId");

-- CreateIndex
CREATE INDEX "ProjectEvent_projectId_createdAt_idx" ON "ProjectEvent"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "ProjectEvent_projectId_type_idx" ON "ProjectEvent"("projectId", "type");

-- CreateIndex
CREATE INDEX "Notification_userId_readAt_idx" ON "Notification"("userId", "readAt");

-- CreateIndex
CREATE INDEX "Notification_emailStatus_idx" ON "Notification"("emailStatus");

-- AddForeignKey
ALTER TABLE "Unit" ADD CONSTRAINT "Unit_reportsToRoleId_fkey" FOREIGN KEY ("reportsToRoleId") REFERENCES "OrgRole"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgRole" ADD CONSTRAINT "OrgRole_reportsToId_fkey" FOREIGN KEY ("reportsToId") REFERENCES "OrgRole"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgRoleHolder" ADD CONSTRAINT "OrgRoleHolder_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "OrgRole"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgRoleHolder" ADD CONSTRAINT "OrgRoleHolder_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgRoleHolder" ADD CONSTRAINT "OrgRoleHolder_grantedById_fkey" FOREIGN KEY ("grantedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgRoleHolder" ADD CONSTRAINT "OrgRoleHolder_revokedById_fkey" FOREIGN KEY ("revokedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UnitManagerAssignment" ADD CONSTRAINT "UnitManagerAssignment_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "Unit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UnitManagerAssignment" ADD CONSTRAINT "UnitManagerAssignment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UnitManagerAssignment" ADD CONSTRAINT "UnitManagerAssignment_appointedById_fkey" FOREIGN KEY ("appointedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManagerDelegation" ADD CONSTRAINT "ManagerDelegation_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "Unit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManagerDelegation" ADD CONSTRAINT "ManagerDelegation_delegateId_fkey" FOREIGN KEY ("delegateId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManagerDelegation" ADD CONSTRAINT "ManagerDelegation_grantedById_fkey" FOREIGN KEY ("grantedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManagerDelegation" ADD CONSTRAINT "ManagerDelegation_revokedById_fkey" FOREIGN KEY ("revokedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_cardId_fkey" FOREIGN KEY ("cardId") REFERENCES "Card"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_completedById_fkey" FOREIGN KEY ("completedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_cancelledById_fkey" FOREIGN KEY ("cancelledById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectStage" ADD CONSTRAINT "ProjectStage_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectStage" ADD CONSTRAINT "ProjectStage_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "Unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectStage" ADD CONSTRAINT "ProjectStage_startedById_fkey" FOREIGN KEY ("startedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectStage" ADD CONSTRAINT "ProjectStage_completedById_fkey" FOREIGN KEY ("completedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectStageMember" ADD CONSTRAINT "ProjectStageMember_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "ProjectStage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectStageMember" ADD CONSTRAINT "ProjectStageMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectDeadlineSuggestion" ADD CONSTRAINT "ProjectDeadlineSuggestion_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectDeadlineSuggestion" ADD CONSTRAINT "ProjectDeadlineSuggestion_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "ProjectStage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectDeadlineSuggestion" ADD CONSTRAINT "ProjectDeadlineSuggestion_suggestedById_fkey" FOREIGN KEY ("suggestedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectDeadlineSuggestion" ADD CONSTRAINT "ProjectDeadlineSuggestion_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientPendency" ADD CONSTRAINT "ClientPendency_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientPendency" ADD CONSTRAINT "ClientPendency_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "ProjectStage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientPendency" ADD CONSTRAINT "ClientPendency_startedById_fkey" FOREIGN KEY ("startedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientPendency" ADD CONSTRAINT "ClientPendency_endedById_fkey" FOREIGN KEY ("endedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectEvent" ADD CONSTRAINT "ProjectEvent_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectEvent" ADD CONSTRAINT "ProjectEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ─────────────────────────────────────────────────────────────────────────────
-- Índices parciais (o Prisma não os representa no schema; NÃO remover em migrações futuras)
-- ─────────────────────────────────────────────────────────────────────────────

-- No máximo um Project não cancelado por Card.
CREATE UNIQUE INDEX "Project_one_open_per_card" ON "Project"("cardId") WHERE "status" <> 'CANCELADO';

-- No máximo uma delegação ativa por Unidade.
CREATE UNIQUE INDEX "ManagerDelegation_one_active_per_unit" ON "ManagerDelegation"("unitId") WHERE "revokedAt" IS NULL;

-- Consulta de titulares ativos por papel.
CREATE INDEX "OrgRoleHolder_active" ON "OrgRoleHolder"("roleId") WHERE "revokedAt" IS NULL;

-- ─────────────────────────────────────────────────────────────────────────────
-- Backfill da gerência oficial (idempotente): preserva as permissões atuais
-- ─────────────────────────────────────────────────────────────────────────────

INSERT INTO "UnitManagerAssignment" ("id", "unitId", "userId", "appointedAt", "updatedAt")
SELECT gen_random_uuid()::text, usr."departmentId", usr."id", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "User" usr
WHERE usr."departmentRole" = 'GERENTE' AND usr."departmentId" IS NOT NULL
ON CONFLICT ("unitId") DO NOTHING;

INSERT INTO "UnitManagerAssignment" ("id", "unitId", "userId", "appointedAt", "updatedAt")
SELECT gen_random_uuid()::text, sm."unitId", sm."userId", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "SectorMember" sm
WHERE sm."role" = 'GERENTE'
ON CONFLICT ("unitId") DO NOTHING;

-- ─────────────────────────────────────────────────────────────────────────────
-- Carga inicial da estrutura organizacional (D-16), idempotente. Nenhum titular é atribuído.
-- ─────────────────────────────────────────────────────────────────────────────

INSERT INTO "OrgRole" ("id", "code", "name", "globalRole", "isProjectAuthority", "createdAt", "updatedAt") VALUES
  (gen_random_uuid()::text, 'PRESIDENCIA',         'Presidência',           'PRESIDENTE',      false, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'VICE_PRESIDENCIA',    'Vice-Presidência',      'VICE_PRESIDENTE', false, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'DIRETORIA_PROJETOS',  'Diretoria de Projetos', NULL,              true,  CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'DIRETORIA_COMERCIAL', 'Diretoria Comercial',   NULL,              false, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;

UPDATE "OrgRole" SET "reportsToId" = (SELECT "id" FROM "OrgRole" WHERE "code" = 'PRESIDENCIA')
WHERE "code" IN ('VICE_PRESIDENCIA', 'DIRETORIA_PROJETOS', 'DIRETORIA_COMERCIAL') AND "reportsToId" IS NULL;

UPDATE "Unit" u SET "reportsToRoleId" = r."id"
FROM "OrgRole" r
WHERE u."reportsToRoleId" IS NULL
  AND r."code" = CASE u."code"
    WHEN 'ADMJURFIN'           THEN 'VICE_PRESIDENCIA'
    WHEN 'GENTE'               THEN 'VICE_PRESIDENCIA'
    WHEN 'NEGOCIOS'            THEN 'DIRETORIA_COMERCIAL'
    WHEN 'MIDIAS'              THEN 'DIRETORIA_COMERCIAL'
    WHEN 'DESIGN_CONCEPCAO'    THEN 'DIRETORIA_PROJETOS'
    WHEN 'TEC_SOFTWARE'        THEN 'DIRETORIA_PROJETOS'
    WHEN 'DADOS_INTELIGENCIA'  THEN 'DIRETORIA_PROJETOS'
    WHEN 'CIENCIA_CONSULTORIA' THEN 'DIRETORIA_PROJETOS'
    WHEN 'ENG_INOVACAO'        THEN 'DIRETORIA_PROJETOS'
  END;
