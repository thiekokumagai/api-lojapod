/**
 * Controle de estoque por loja com exceção por produto.
 *
 * - `StoreSettings.trackStockDefault`: padrão da loja (true = controla, o comportamento de sempre).
 * - `Product.trackStock`: null segue a loja; true sempre controla; false nunca controla.
 * - Vendido por peso nunca controla em unidades (regra que já existia).
 *
 * Produto sem controle vende sem travar por estoque, não baixa estoque, não gera movimentação nem
 * alerta, e não é escondido automaticamente: quem desliga é o lojista (isVisible).
 */
export interface StockTrackingProduct {
  trackStock?: boolean | null;
  isSoldByWeight?: boolean | null;
}

/** Estoque que o catálogo público e o cálculo de combos usam para produto sem controle. */
export const UNLIMITED_STOCK = 99999;

export function shouldTrackStock(
  product: StockTrackingProduct | null | undefined,
  storeDefault: boolean | null | undefined,
): boolean {
  if (product?.isSoldByWeight === true) return false;
  if (product?.trackStock === true || product?.trackStock === false) {
    return product.trackStock;
  }
  return storeDefault !== false;
}

/** Estoque efetivo de uma variação: o real quando há controle; ilimitado quando não há. */
export function effectiveStock(
  stock: number | null | undefined,
  tracked: boolean,
): number {
  return tracked ? (stock ?? 0) : UNLIMITED_STOCK;
}

interface StockTrackingTx {
  product: {
    findUnique(args: {
      where: { id: string };
      select: { trackStock: true; isSoldByWeight: true };
    }): Promise<StockTrackingProduct | null>;
  };
  storeSettings: {
    findFirst(args: {
      where: { storeId: string };
      select: { trackStockDefault: true };
    }): Promise<{ trackStockDefault: boolean | null } | null>;
  };
}

/**
 * Resolve, dentro de uma transação, se cada produto controla estoque. Lê o padrão da loja uma vez e
 * guarda o resultado por produto (um pedido costuma repetir produtos e componentes de combo).
 */
export function createStockTrackingResolver(
  tx: StockTrackingTx,
  storeId: string | null | undefined,
): (productId: string | null | undefined) => Promise<boolean> {
  let storeDefault: Promise<boolean> | null = null;
  const byProduct = new Map<string, Promise<boolean>>();

  const loadStoreDefault = (): Promise<boolean> => {
    if (!storeDefault) {
      storeDefault = storeId
        ? tx.storeSettings
            .findFirst({
              where: { storeId },
              select: { trackStockDefault: true },
            })
            .then((s) => s?.trackStockDefault !== false)
        : Promise.resolve(true);
    }
    return storeDefault;
  };

  return (productId) => {
    if (!productId) return loadStoreDefault();
    let cached = byProduct.get(productId);
    if (!cached) {
      // Em sequência: consultas paralelas na mesma transação interativa só disputam a conexão
      cached = loadStoreDefault().then(async (def) =>
        shouldTrackStock(
          await tx.product.findUnique({
            where: { id: productId },
            select: { trackStock: true, isSoldByWeight: true },
          }),
          def,
        ),
      );
      byProduct.set(productId, cached);
    }
    return cached;
  };
}
