-- P6 Registo de Despesas sem Comprovante (protótipo v689). Aditivo e idempotente.
CREATE TABLE IF NOT EXISTS "ExpenseNoReceipt" (
  "id" TEXT NOT NULL,
  "number" TEXT NOT NULL,
  "date" TIMESTAMP(3) NOT NULL,
  "responsible" TEXT NOT NULL,
  "projectId" TEXT,
  "notes" TEXT,
  "attachmentUrl" TEXT,
  "attachmentName" TEXT,
  "total" DECIMAL(16,2) NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'AOA',
  "lines" JSONB NOT NULL DEFAULT '[]',
  "history" JSONB NOT NULL DEFAULT '[]',
  "createdById" TEXT,
  "createdByName" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "deletedAt" TIMESTAMP(3),
  CONSTRAINT "ExpenseNoReceipt_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ExpenseNoReceipt_number_key" ON "ExpenseNoReceipt"("number");
CREATE INDEX IF NOT EXISTS "ExpenseNoReceipt_date_idx" ON "ExpenseNoReceipt"("date");
CREATE INDEX IF NOT EXISTS "ExpenseNoReceipt_projectId_idx" ON "ExpenseNoReceipt"("projectId");

ALTER TABLE "PurchaseOrderItem" ADD COLUMN IF NOT EXISTS "dscExpenseId" TEXT;
ALTER TABLE "PurchaseOrderItem" ADD COLUMN IF NOT EXISTS "dscExpenseNumber" TEXT;
ALTER TABLE "PurchaseOrderItem" ADD COLUMN IF NOT EXISTS "dscRealAmount" DECIMAL(16,2);
ALTER TABLE "PurchaseOrderItem" ADD COLUMN IF NOT EXISTS "dscRealQty" DECIMAL(16,4);
ALTER TABLE "PurchaseOrderItem" ADD COLUMN IF NOT EXISTS "dscRealUnitPrice" DECIMAL(16,4);
