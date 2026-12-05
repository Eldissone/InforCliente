-- S4 / RG7 Imobilizado (protótipo v451). Aditivo e idempotente.
CREATE TABLE IF NOT EXISTS "FixedAsset" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "assetClass" TEXT NOT NULL,
  "assetGroup" TEXT NOT NULL DEFAULT 'C',
  "acquisitionDate" TIMESTAMP(3) NOT NULL,
  "inServiceDate" TIMESTAMP(3),
  "value" DECIMAL(16,2) NOT NULL,
  "usefulLifeYears" DECIMAL(6,2) NOT NULL,
  "allocation" TEXT NOT NULL DEFAULT 'SEDE',
  "projectId" TEXT,
  "vehicleId" TEXT,
  "supplierId" TEXT,
  "supplierName" TEXT,
  "invoiceNumber" TEXT,
  "purchaseOrderId" TEXT,
  "serial" TEXT,
  "location" TEXT,
  "responsible" TEXT,
  "status" TEXT NOT NULL DEFAULT 'EM_USO',
  "exitDate" TIMESTAMP(3),
  "saleValue" DECIMAL(16,2),
  "exitReason" TEXT,
  "notes" TEXT,
  "additions" JSONB NOT NULL DEFAULT '[]',
  "history" JSONB NOT NULL DEFAULT '[]',
  "createdById" TEXT,
  "createdByName" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "deletedAt" TIMESTAMP(3),
  CONSTRAINT "FixedAsset_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "FixedAsset_code_key" ON "FixedAsset"("code");
CREATE INDEX IF NOT EXISTS "FixedAsset_assetClass_idx" ON "FixedAsset"("assetClass");
CREATE INDEX IF NOT EXISTS "FixedAsset_status_idx" ON "FixedAsset"("status");
CREATE INDEX IF NOT EXISTS "FixedAsset_projectId_idx" ON "FixedAsset"("projectId");
