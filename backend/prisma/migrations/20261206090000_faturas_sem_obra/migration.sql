-- Protótipo v747: faturas emitidas sem obra (Manutenção, Venda de Produtos, Outros)
ALTER TABLE "Invoice" ALTER COLUMN "projectId" DROP NOT NULL;
ALTER TABLE "Invoice" ADD COLUMN "businessArea" TEXT;
ALTER TABLE "Invoice" ADD COLUMN "currency" TEXT;
