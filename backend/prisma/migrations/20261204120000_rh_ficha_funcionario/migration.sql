-- RH-1: ficha completa do funcionário (protótipo R1 Funcionários).
-- Só colunas novas e opcionais em Personnel; nada é removido nem renomeado.
-- Os campos de salário e conta bancária só saem pela API do RH (rh:ver_salarios).

ALTER TABLE "Personnel" ADD COLUMN IF NOT EXISTS "phone2" TEXT;
ALTER TABLE "Personnel" ADD COLUMN IF NOT EXISTS "address" TEXT;
ALTER TABLE "Personnel" ADD COLUMN IF NOT EXISTS "costCenter" TEXT;
ALTER TABLE "Personnel" ADD COLUMN IF NOT EXISTS "salaryLevel" DECIMAL(16,2);
ALTER TABLE "Personnel" ADD COLUMN IF NOT EXISTS "salaryCurrency" TEXT;
ALTER TABLE "Personnel" ADD COLUMN IF NOT EXISTS "hourlyCost" DECIMAL(16,2);
ALTER TABLE "Personnel" ADD COLUMN IF NOT EXISTS "bankName" TEXT;
ALTER TABLE "Personnel" ADD COLUMN IF NOT EXISTS "iban" TEXT;
