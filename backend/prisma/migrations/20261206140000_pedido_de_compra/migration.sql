-- Plano v746 Fase C: Pedido de Compra (porta de entrada de todas as compras) e ligação às Necessidades da cotação
-- AlterTable
ALTER TABLE "WorkNeed" ADD COLUMN     "purchaseRequestId" TEXT;

-- CreateTable
CREATE TABLE "PurchaseRequest" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "area" TEXT NOT NULL DEFAULT 'OBRA',
    "projectId" TEXT,
    "vehicle" TEXT,
    "urgent" BOOLEAN NOT NULL DEFAULT false,
    "neededBy" TIMESTAMP(3),
    "justification" TEXT,
    "items" JSONB NOT NULL DEFAULT '[]',
    "phase" TEXT NOT NULL DEFAULT 'PEDIDO',
    "choice" JSONB,
    "approvals" JSONB NOT NULL DEFAULT '{}',
    "orderNotes" JSONB NOT NULL DEFAULT '[]',
    "chat" JSONB NOT NULL DEFAULT '[]',
    "history" JSONB NOT NULL DEFAULT '[]',
    "requisitionId" TEXT,
    "requestedById" TEXT,
    "requestedByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PurchaseRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseRequest_number_key" ON "PurchaseRequest"("number");

-- CreateIndex
CREATE INDEX "PurchaseRequest_phase_idx" ON "PurchaseRequest"("phase");

-- CreateIndex
CREATE INDEX "PurchaseRequest_projectId_idx" ON "PurchaseRequest"("projectId");

-- CreateIndex
CREATE INDEX "PurchaseRequest_createdAt_idx" ON "PurchaseRequest"("createdAt");

-- CreateIndex
CREATE INDEX "WorkNeed_purchaseRequestId_idx" ON "WorkNeed"("purchaseRequestId");

-- AddForeignKey
ALTER TABLE "WorkNeed" ADD CONSTRAINT "WorkNeed_purchaseRequestId_fkey" FOREIGN KEY ("purchaseRequestId") REFERENCES "PurchaseRequest"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseRequest" ADD CONSTRAINT "PurchaseRequest_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

