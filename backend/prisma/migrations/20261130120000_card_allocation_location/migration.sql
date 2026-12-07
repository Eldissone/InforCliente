-- T6 Alocação de Cartões: localização do cartão quando não está numa obra
ALTER TABLE "CardAllocation" ADD COLUMN IF NOT EXISTS "location" TEXT;
