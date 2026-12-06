-- S5 Ferramentas e Equipamentos: responsável e histórico de cada unidade
ALTER TABLE "Item" ADD COLUMN "responsibleName" TEXT;
ALTER TABLE "Item" ADD COLUMN "history" JSONB NOT NULL DEFAULT '[]';
