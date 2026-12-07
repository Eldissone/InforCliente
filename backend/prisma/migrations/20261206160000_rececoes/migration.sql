-- Plano v746 Fase D: Receções — o que já entrou no armazém por linha de pedido
-- AlterTable
ALTER TABLE "PurchaseOrderItem" ADD COLUMN     "receivedQuantity" DECIMAL(16,4) NOT NULL DEFAULT 0,
ADD COLUMN     "receptionSkip" TEXT,
ADD COLUMN     "receptions" JSONB NOT NULL DEFAULT '[]';

