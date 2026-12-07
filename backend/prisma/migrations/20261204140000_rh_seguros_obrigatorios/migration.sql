-- RH-4: Seguros Obrigatórios do pessoal (protótipo R5).
-- Tabela nova e independente; não toca nos seguros da Frota.
CREATE TABLE IF NOT EXISTS "PersonnelInsurance" (
  "id"               TEXT NOT NULL,
  "code"             TEXT NOT NULL,
  "type"             TEXT NOT NULL,
  "insurer"          TEXT NOT NULL,
  "policyNumber"     TEXT,
  "startDate"        TIMESTAMP(3),
  "endDate"          TIMESTAMP(3),
  "datesConfirmed"   BOOLEAN NOT NULL DEFAULT true,
  "premium"          DECIMAL(16,2),
  "paymentMode"      TEXT,
  "purchaseOrderRef" TEXT,
  "notes"            TEXT,
  "createdById"      TEXT,
  "createdAt"        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"        TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PersonnelInsurance_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "PersonnelInsurance_code_key" ON "PersonnelInsurance"("code");
CREATE INDEX IF NOT EXISTS "PersonnelInsurance_type_idx" ON "PersonnelInsurance"("type");
CREATE INDEX IF NOT EXISTS "PersonnelInsurance_endDate_idx" ON "PersonnelInsurance"("endDate");
