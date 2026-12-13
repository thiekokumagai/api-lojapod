-- Loja com produtos para maiores de 18 anos: a vitrine pergunta a idade ao abrir. Desligado em todas as lojas.
ALTER TABLE "store_settings" ADD COLUMN "ageVerificationEnabled" BOOLEAN NOT NULL DEFAULT false;
