-- Protótipo v732/v750/v752: comprovativos guardados no próprio movimento bancário
ALTER TABLE "BankMovement" ADD COLUMN "attachments" JSONB NOT NULL DEFAULT '[]';
