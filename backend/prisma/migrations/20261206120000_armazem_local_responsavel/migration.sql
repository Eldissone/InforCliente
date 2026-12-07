-- Configurar Armazéns: local e responsável
ALTER TABLE "Warehouse" ADD COLUMN "location" TEXT;
ALTER TABLE "Warehouse" ADD COLUMN "responsible" TEXT;
