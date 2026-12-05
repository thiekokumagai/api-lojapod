import {
  UNLIMITED_STOCK,
  createStockTrackingResolver,
  effectiveStock,
  shouldTrackStock,
} from './stock-tracking';

describe('stock-tracking (padrão da loja + exceção por produto)', () => {
  describe('shouldTrackStock', () => {
    it.each([
      // [trackStock do produto, padrão da loja, esperado]
      [null, true, true],
      [null, false, false],
      [undefined, undefined, true],
      [null, null, true],
      [true, false, true],
      [false, true, false],
    ])('produto=%s loja=%s -> %s', (trackStock, storeDefault, expected) => {
      expect(shouldTrackStock({ trackStock }, storeDefault)).toBe(expected);
    });

    it('vendido por peso nunca controla, mesmo forçado', () => {
      expect(
        shouldTrackStock({ trackStock: true, isSoldByWeight: true }, true),
      ).toBe(false);
    });

    it('sem produto segue a loja', () => {
      expect(shouldTrackStock(null, false)).toBe(false);
      expect(shouldTrackStock(undefined, undefined)).toBe(true);
    });
  });

  it('effectiveStock: real com controle, ilimitado sem controle', () => {
    expect(effectiveStock(3, true)).toBe(3);
    expect(effectiveStock(null, true)).toBe(0);
    expect(effectiveStock(0, false)).toBe(UNLIMITED_STOCK);
  });

  describe('createStockTrackingResolver', () => {
    function makeTx(
      storeDefault: boolean | null,
      products: Record<string, { trackStock: boolean | null }>,
    ) {
      return {
        storeSettings: {
          findFirst: jest
            .fn()
            .mockResolvedValue(
              storeDefault === null
                ? null
                : { trackStockDefault: storeDefault },
            ),
        },
        product: {
          findUnique: jest.fn(({ where }: { where: { id: string } }) =>
            Promise.resolve(
              products[where.id]
                ? { ...products[where.id], isSoldByWeight: false }
                : null,
            ),
          ),
        },
      };
    }

    it('lê o padrão da loja uma vez e guarda cada produto', async () => {
      const tx = makeTx(false, {
        pao: { trackStock: null },
        refri: { trackStock: true },
      });
      const isTracked = createStockTrackingResolver(tx, 'store-1');

      await expect(isTracked('pao')).resolves.toBe(false);
      await expect(isTracked('refri')).resolves.toBe(true);
      await expect(isTracked('pao')).resolves.toBe(false);

      expect(tx.storeSettings.findFirst).toHaveBeenCalledTimes(1);
      expect(tx.product.findUnique).toHaveBeenCalledTimes(2);
    });

    it('loja sem configuração controla estoque (comportamento de sempre)', async () => {
      const tx = makeTx(null, { pao: { trackStock: null } });
      const isTracked = createStockTrackingResolver(tx, 'store-1');
      await expect(isTracked('pao')).resolves.toBe(true);
    });

    it('sem loja não consulta configuração', async () => {
      const tx = makeTx(false, { pao: { trackStock: null } });
      const isTracked = createStockTrackingResolver(tx, null);
      await expect(isTracked('pao')).resolves.toBe(true);
      expect(tx.storeSettings.findFirst).not.toHaveBeenCalled();
    });
  });
});
