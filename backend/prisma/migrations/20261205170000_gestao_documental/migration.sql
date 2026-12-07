-- D1 Gestão Documental (X-Soft) e D4 Arquivo de Documentos. Aditivo e idempotente.
CREATE TABLE IF NOT EXISTS "ArchiveDocument" (
  "id" TEXT NOT NULL,
  "docType" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "entity" TEXT,
  "reference" TEXT,
  "date" TIMESTAMP(3),
  "expiresAt" TIMESTAMP(3),
  "url" TEXT NOT NULL,
  "fileName" TEXT,
  "mimeType" TEXT,
  "notes" TEXT,
  "createdById" TEXT,
  "createdByName" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deletedAt" TIMESTAMP(3),
  CONSTRAINT "ArchiveDocument_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ArchiveDocument_docType_idx" ON "ArchiveDocument"("docType");
CREATE INDEX IF NOT EXISTS "ArchiveDocument_expiresAt_idx" ON "ArchiveDocument"("expiresAt");

CREATE TABLE IF NOT EXISTS "DocumentDelivery" (
  "key" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "reason" TEXT,
  "byName" TEXT,
  "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DocumentDelivery_pkey" PRIMARY KEY ("key")
);
