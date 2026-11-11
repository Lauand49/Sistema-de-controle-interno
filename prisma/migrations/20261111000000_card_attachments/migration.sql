-- Anexo em PDF da proposta de um card (aditiva: só cria tabela, índice e chaves).
CREATE TABLE "CardAttachment" (
    "id" TEXT NOT NULL,
    "cardId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'PROPOSTA',
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "uploadedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CardAttachment_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CardAttachment_cardId_key" ON "CardAttachment"("cardId");
ALTER TABLE "CardAttachment"
    ADD CONSTRAINT "CardAttachment_cardId_fkey"
    FOREIGN KEY ("cardId") REFERENCES "Card"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CardAttachment"
    ADD CONSTRAINT "CardAttachment_uploadedById_fkey"
    FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
