-- RG1 Produtos: provisórios por validar (protótipo v675). Aditivo e idempotente.
ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "provisional" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "provisionalBy" TEXT;
ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "provisionalAt" TIMESTAMP(3);
