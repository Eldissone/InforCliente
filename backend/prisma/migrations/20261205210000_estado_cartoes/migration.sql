-- Protótipo v742/v746: estado do cartão de cada conta (Gerir Cartão).
-- Só acrescenta colunas; nenhum dado existente muda.
ALTER TABLE "PettyCashCard" ADD COLUMN "hasCard" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "PettyCashCard" ADD COLUMN "cardStatus" TEXT NOT NULL DEFAULT 'ATIVO';
ALTER TABLE "PettyCashCard" ADD COLUMN "cardReason" TEXT;
ALTER TABLE "PettyCashCard" ADD COLUMN "cardRequest" JSONB;
ALTER TABLE "PettyCashCard" ADD COLUMN "cardHistory" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "PettyCashCard" ADD COLUMN "previousCards" JSONB NOT NULL DEFAULT '[]';
