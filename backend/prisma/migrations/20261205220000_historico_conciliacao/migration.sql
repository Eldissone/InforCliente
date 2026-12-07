-- Protótipo v740: histórico de conciliação de cada movimento bancário.
-- Só acrescenta a coluna; os movimentos existentes ficam com o histórico vazio.
ALTER TABLE "BankMovement" ADD COLUMN "reconciliationLog" JSONB NOT NULL DEFAULT '[]';
