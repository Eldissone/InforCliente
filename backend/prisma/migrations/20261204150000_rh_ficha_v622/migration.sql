-- RH: ficha do funcionário como no protótipo v622 — nível profissional, subcontratação
-- (nível, forma, empresa intermediária) e câmbio próprio do salário. Só colunas novas e opcionais.
ALTER TABLE "Personnel" ADD COLUMN IF NOT EXISTS "professionalLevel" TEXT;
ALTER TABLE "Personnel" ADD COLUMN IF NOT EXISTS "subcontractLevel" TEXT;
ALTER TABLE "Personnel" ADD COLUMN IF NOT EXISTS "subcontractVia" TEXT;
ALTER TABLE "Personnel" ADD COLUMN IF NOT EXISTS "intermediaryCompany" TEXT;
ALTER TABLE "Personnel" ADD COLUMN IF NOT EXISTS "salaryExchangeRate" DECIMAL(16,6);
