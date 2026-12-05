-- I1 Importações (protótipo v467). Aditivo e idempotente.
CREATE TABLE IF NOT EXISTS "ImportProcess" (
  "id" TEXT NOT NULL,
  "du" TEXT,
  "rf" TEXT,
  "broker" TEXT,
  "bl" TEXT,
  "supplierName" TEXT,
  "invoice" TEXT,
  "reason" TEXT,
  "projectId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'EM_CURSO',
  "notes" TEXT,
  "purchaseOrderIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "lines" JSONB NOT NULL DEFAULT '[]',
  "history" JSONB NOT NULL DEFAULT '[]',
  "createdById" TEXT,
  "createdByName" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "deletedAt" TIMESTAMP(3),
  CONSTRAINT "ImportProcess_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ImportProcess_status_idx" ON "ImportProcess"("status");
CREATE INDEX IF NOT EXISTS "ImportProcess_du_idx" ON "ImportProcess"("du");
