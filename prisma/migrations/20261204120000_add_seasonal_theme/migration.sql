-- Tema sazonal (decoração da loja, ex.: Natal). Coluna opcional: lojas sem tema ficam com NULL.
ALTER TABLE "store_settings" ADD COLUMN "seasonalTheme" JSONB;
