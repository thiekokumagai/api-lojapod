-- Controle de estoque: padrão da loja + exceção por produto (null = segue a loja)
ALTER TABLE "store_settings" ADD COLUMN "trackStockDefault" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "products" ADD COLUMN "trackStock" BOOLEAN;

-- false = a venda não baixou estoque; cancelar/editar/recuperar o pedido não devolve nem baixa de novo
ALTER TABLE "order_items" ADD COLUMN "stockTracked" BOOLEAN NOT NULL DEFAULT true;