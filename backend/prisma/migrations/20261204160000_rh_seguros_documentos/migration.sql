-- RH-4: documentos da apólice (apólice, fatura, comprovativo) — coluna nova, opcional.
ALTER TABLE "PersonnelInsurance" ADD COLUMN IF NOT EXISTS "attachments" JSONB NOT NULL DEFAULT '[]';
