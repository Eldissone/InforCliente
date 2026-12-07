-- Plano v746 Fase C: prazo de entrega, canal e confirmação escrita de cada proposta (mapa com pesos)
-- AlterTable
ALTER TABLE "NeedQuote" ADD COLUMN     "channel" TEXT,
ADD COLUMN     "deliveryDays" INTEGER,
ADD COLUMN     "writtenConfirmed" BOOLEAN NOT NULL DEFAULT false;

