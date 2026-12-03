-- Centro de notificações: "Limpar" esconde da lista as notificações já vistas.
ALTER TABLE "Notification" ADD COLUMN IF NOT EXISTS "clearedAt" TIMESTAMP(3);
