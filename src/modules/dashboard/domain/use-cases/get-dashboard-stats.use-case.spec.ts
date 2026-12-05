import { ForbiddenException } from '@nestjs/common';
import { GetDashboardStatsUseCase } from './get-dashboard-stats.use-case';

function buildPrisma(orders: any[]) {
  return {
    order: { findMany: jest.fn().mockResolvedValue(orders) },
    product: {
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
    },
    storeSession: { findMany: jest.fn().mockResolvedValue([]) },
    storeSettings: { findMany: jest.fn().mockResolvedValue([]) },
    cartDraft: { count: jest.fn().mockResolvedValue(0) },
  } as any;
}

const product = (id: string, costPrice: number | null, categoryId = 'cat1') => ({
  id,
  title: `Produto ${id}`,
  costPrice,
  categoryId,
  images: [],
  category: { title: 'Cat' },
});

const item = (over: any) => ({
  isCombo: false,
  comboId: null,
  comboSnapshot: null,
  combo: null,
  ...over,
});

describe('GetDashboardStatsUseCase - lucro e ranking', () => {
  const baseOrder = {
    couponDiscount: 0,
    paymentDiscount: 0,
    receiptDiscount: 0,
    cardFee: 0,
    totalOrder: 0,
    createdAt: new Date(),
  };

  const run = (orders: any[], extra: any = {}) =>
    new GetDashboardStatsUseCase(buildPrisma(orders)).execute({
      storeId: 's1',
      ...extra,
    });

  it('recusa consulta sem storeId (não soma todas as lojas)', async () => {
    const prisma = buildPrisma([]);
    await expect(
      new GetDashboardStatsUseCase(prisma).execute({}),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.order.findMany).not.toHaveBeenCalled();
  });

  it('filtra pedidos por storeId e exclui CANCELLED', async () => {
    const prisma = buildPrisma([]);
    await new GetDashboardStatsUseCase(prisma).execute({ storeId: 's1' });
    const where = prisma.order.findMany.mock.calls[0][0].where;
    expect(where.storeId).toBe('s1');
    expect(where.status).toEqual({ not: 'CANCELLED' });
  });

  it('calcula lucro bruto e margem com cupom e taxa de cartão (frete fora)', async () => {
    // itens 100, cupom 10, taxa 5, custo 40 => lucro 100-10-40-5 = 45; margem 45/90 = 50%
    const res = await run([
      {
        ...baseOrder,
        id: 'o1',
        totalOrder: 120, // inclui frete, que não pode afetar o lucro
        couponDiscount: 10,
        cardFee: 5,
        items: [
          item({
            id: 'i1',
            productId: 'p1',
            productName: 'Produto p1',
            price: 50,
            quantity: 2,
            product: product('p1', 20),
          }),
        ],
      },
    ]);
    expect(res.stats.lucroBruto).toBe(45);
    expect(res.stats.margemBruta).toBe(50);
    expect(res.stats.custoProdutosVendidos).toBe(40);
    expect(res.semCusto.count).toBe(0);
    expect(res.bestSellers[0]).toMatchObject({ lucro: 45, margem: 50, semCusto: false });
  });

  it('produto sem custo: fora do lucro/margem, listado em semCusto, margem null', async () => {
    const res = await run([
      {
        ...baseOrder,
        id: 'o1',
        items: [
          item({ id: 'i1', productId: 'p1', productName: 'Com custo', price: 100, quantity: 1, product: product('p1', 60) }),
          item({ id: 'i2', productId: 'p2', productName: 'Sem custo', price: 100, quantity: 5, product: product('p2', null) }),
        ],
      },
    ]);
    expect(res.stats.lucroBruto).toBe(40);
    expect(res.stats.margemBruta).toBe(40); // não 100%: o item sem custo não entra
    expect(res.semCusto.count).toBe(1);
    expect(res.semCusto.produtos).toEqual([{ id: 'p2', title: 'Sem custo' }]);
    const semCusto = res.bestSellers.find((b) => b.id === 'p2');
    expect(semCusto).toMatchObject({ lucro: null, margem: null, semCusto: true });
  });

  it('combo usa productCostPrice do snapshot', async () => {
    const res = await run([
      {
        ...baseOrder,
        id: 'o1',
        items: [
          item({
            id: 'i1',
            isCombo: true,
            comboId: 'c1',
            productName: 'Combo',
            price: 100,
            quantity: 1,
            combo: { name: 'Combo', imageUrl: null, categoryId: 'cat1', category: { title: 'Cat' } },
            comboSnapshot: {
              items: [
                { productCostPrice: 30, quantity: 1 },
                { productCostPrice: 10, quantity: 2 },
              ],
            },
          }),
        ],
      },
    ]);
    expect(res.stats.custoProdutosVendidos).toBe(50);
    expect(res.stats.lucroBruto).toBe(50);
  });

  describe('ordenação do ranking', () => {
    const orders = [
      {
        ...baseOrder,
        id: 'o1',
        items: [
          // A: muita quantidade, margem baixa (rev 100, lucro 10, margem 10%)
          item({ id: 'a', productId: 'A', productName: 'A', price: 10, quantity: 10, product: product('A', 9) }),
          // B: lucro maior (rev 400, lucro 200, margem 50%)
          item({ id: 'b', productId: 'B', productName: 'B', price: 200, quantity: 2, product: product('B', 100) }),
          // C: maior margem, pouco volume (rev 10, lucro 9, margem 90%)
          item({ id: 'c', productId: 'C', productName: 'C', price: 10, quantity: 1, product: product('C', 1) }),
          // D: maior faturamento, sem custo
          item({ id: 'd', productId: 'D', productName: 'D', price: 1000, quantity: 1, product: product('D', null) }),
        ],
      },
    ];
    const ids = async (sortBy: any) =>
      (await run(orders, { sortBy })).bestSellers.map((b) => b.id);

    it('quantity', async () => expect(await ids('quantity')).toEqual(['A', 'B', 'C', 'D']));
    it('revenue', async () => expect(await ids('revenue')).toEqual(['D', 'B', 'A', 'C']));
    it('profit (sem custo no fim)', async () => expect(await ids('profit')).toEqual(['B', 'A', 'C', 'D']));
    it('margin (sem custo no fim)', async () => expect(await ids('margin')).toEqual(['C', 'B', 'A', 'D']));
  });

  it('categoryId filtra só o ranking; os cards seguem com todas as vendas', async () => {
    const res = await run(
      [
        {
          ...baseOrder,
          id: 'o1',
          items: [
            item({ id: 'a', productId: 'A', productName: 'A', price: 100, quantity: 1, product: product('A', 50, 'cat1') }),
            item({ id: 'b', productId: 'B', productName: 'B', price: 100, quantity: 1, product: product('B', 50, 'cat2') }),
          ],
        },
      ],
      { categoryId: 'cat2' },
    );
    expect(res.bestSellers.map((b) => b.id)).toEqual(['B']);
    expect(res.stats.lucroBruto).toBe(100);
  });
  describe('comparacao com o período anterior', () => {
    const orders = [
      {
        ...baseOrder,
        id: 'o1',
        totalOrder: 120,
        cardFee: 5,
        items: [
          item({ id: 'i1', productId: 'p1', productName: 'p1', price: 50, quantity: 2, product: product('p1', 20) }),
        ],
      },
    ];

    it('busca o período anterior antes do início e devolve os mesmos KPIs', async () => {
      const prisma = buildPrisma(orders);
      const res = await new GetDashboardStatsUseCase(prisma).execute({
        storeId: 's1',
        startDate: '2026-01-10',
        endDate: '2026-01-16',
      });

      const prevWhere = prisma.order.findMany.mock.calls[1][0].where;
      expect(prevWhere.storeId).toBe('s1');
      expect(prevWhere.status).toEqual({ not: 'CANCELLED' });
      expect(prevWhere.createdAt.lte.getTime()).toBeLessThan(
        prisma.order.findMany.mock.calls[0][0].where.createdAt.gte.getTime(),
      );

      // itens 100, taxa 5, custo 40 => lucro 55; margem 55/100
      expect(res.comparacao).toMatchObject({
        totalVendas: 120,
        totalPedidos: 1,
        ticketMedio: 120,
        totalProdutosVendidos: 2,
        lucroBruto: 55,
        margemBruta: 55,
        visitas: 0,
        conversao: 0,
        abandonos: 0,
      });
    });

    it('withComparison=false não faz a consulta extra', async () => {
      const prisma = buildPrisma(orders);
      const res = await new GetDashboardStatsUseCase(prisma).execute({
        storeId: 's1',
        withComparison: false,
      });
      expect(res.comparacao).toBeNull();
      expect(prisma.order.findMany).toHaveBeenCalledTimes(1);
    });
  });
  describe('gráfico (faturamento x lucro) e ranking com limite', () => {
    const at = (iso: string, id: string, qty: number, productId = 'p1', cost = 20) => ({
      ...baseOrder,
      id,
      createdAt: new Date(iso),
      totalOrder: 50 * qty,
      items: [
        item({ id: `i-${id}`, productId, productName: productId, price: 50, quantity: qty, product: product(productId, cost) }),
      ],
    });

    it('cada ponto do gráfico traz faturamento e lucro', async () => {
      const prisma = buildPrisma([at('2026-11-14T14:30:00.000Z', 'o1', 2)]);
      const res = await new GetDashboardStatsUseCase(prisma).execute({
        storeId: 's1',
        startDate: '2026-11-14',
        endDate: '2026-11-14',
        withComparison: false,
      });
      // 10h local: 2 x 50 = 100 de vendas; lucro 100 - 2 x 20 = 60
      expect(res.chartData[10]).toMatchObject({ name: '10h', vendas: 100, lucro: 60 });
      expect(res.chartData[10]).not.toHaveProperty('vendasAnterior');
    });

    it('vendasAnterior vem do período anterior, ponto a ponto', async () => {
      const prisma = {
        ...buildPrisma([]),
        order: {
          findMany: jest
            .fn()
            .mockResolvedValueOnce([at('2026-11-14T14:30:00.000Z', 'o1', 2)]) // atual
            .mockResolvedValueOnce([at('2026-11-13T14:10:00.000Z', 'o0', 1)]), // ontem, 10h local
        },
      } as any;
      const res = await new GetDashboardStatsUseCase(prisma).execute({
        storeId: 's1',
        startDate: '2026-11-14',
        endDate: '2026-11-14',
      });
      expect(res.chartData[10]).toMatchObject({ vendas: 100, vendasAnterior: 50 });
      expect(res.comparacao?.totalVendas).toBe(50);
    });

    it('limit amplia o ranking e é limitado entre 1 e 100', async () => {
      const many = Array.from({ length: 12 }, (_, n) =>
        at('2026-11-14T14:30:00.000Z', `o${n}`, n + 1, `P${n}`),
      );
      const run2 = (limit?: number) =>
        new GetDashboardStatsUseCase(buildPrisma(many)).execute({
          storeId: 's1',
          withComparison: false,
          limit,
        });
      expect((await run2()).bestSellers).toHaveLength(5);
      expect((await run2(10)).bestSellers).toHaveLength(10);
      expect((await run2(500)).bestSellers).toHaveLength(12);
      expect((await run2(0)).bestSellers).toHaveLength(1);
    });
  });
});

describe('GetDashboardStatsUseCase — produtos sem controle de estoque', () => {
  const activeProduct = (
    id: string,
    stock: number,
    over: Record<string, unknown> = {},
  ) => ({
    id,
    storeId: 's1',
    price: 10,
    costPrice: 4,
    isSoldByWeight: false,
    trackStock: null,
    items: [{ stock }],
    ...over,
  });

  const runWith = (products: unknown[], trackStockDefault: boolean) => {
    const prisma = buildPrisma([]) as Record<
      'product' | 'storeSettings',
      { findMany: jest.Mock }
    >;
    prisma.product.findMany.mockResolvedValueOnce(products);
    prisma.storeSettings.findMany.mockResolvedValue([
      { storeId: 's1', trackStockDefault },
    ]);
    return new GetDashboardStatsUseCase(
      prisma as unknown as ConstructorParameters<
        typeof GetDashboardStatsUseCase
      >[0],
    ).execute({
      storeId: 's1',
      withComparison: false,
    });
  };

  it('saldo parado de produto sem controle fica fora dos totais de estoque, mas conta como ativo', async () => {
    const res = await runWith(
      [
        activeProduct('controlado', 3),
        activeProduct('sem-controle', 50, { trackStock: false }),
        activeProduct('peso', 7, { isSoldByWeight: true }),
      ],
      true,
    );
    expect(res.stats.produtosAtivos).toBe(3);
    expect(res.stats.qtdTotalEstoque).toBe(3);
    expect(res.stats.custoProdAtivos).toBe(12);
    expect(res.stats.vendaTotalEstoque).toBe(30);
  });

  it('loja sem controle: só entra o produto com exceção "controlar"', async () => {
    const res = await runWith(
      [
        activeProduct('segue-loja', 50),
        activeProduct('excecao', 2, { trackStock: true }),
      ],
      false,
    );
    expect(res.stats.qtdTotalEstoque).toBe(2);
    expect(res.stats.vendaTotalEstoque).toBe(20);
  });
});

describe('GetDashboardStatsUseCase — custo atual de combos', () => {
  const baseOrder = {
    couponDiscount: 0,
    paymentDiscount: 0,
    receiptDiscount: 0,
    cardFee: 0,
    totalOrder: 0,
    createdAt: new Date(),
  };

  it('combo com todos componentes com custo atual (qty > 1) entra no lucro/margem e sai de semCusto', async () => {
    // 2 combos vendidos a R$ 100 cada (receita 200); cada combo tem 1x p1 (custo 30) + 2x p2 (custo 10) => unitCost 50 => custo total 100 => lucro 100, margem 50%
    const prisma = buildPrisma([
      {
        ...baseOrder,
        id: 'o1',
        totalOrder: 200,
        items: [
          item({
            id: 'i1',
            isCombo: true,
            comboId: 'c1',
            productName: 'BLVK + Xros',
            price: 100,
            quantity: 2,
            combo: {
              name: 'BLVK + Xros',
              imageUrl: null,
              categoryId: 'cat1',
              category: { title: 'Combos' },
              items: [
                { productId: 'p1', quantity: 1, product: { costPrice: 30 } },
                { productId: 'p2', quantity: 2, product: { costPrice: 10 } },
              ],
            },
            comboSnapshot: {
              items: [
                { productId: 'p1', productCostPrice: 0, quantity: 1 },
                { productId: 'p2', productCostPrice: 0, quantity: 2 },
              ],
            },
          }),
        ],
      },
    ]);

    const res = await new GetDashboardStatsUseCase(prisma).execute({
      storeId: 's1',
    });
    expect(res.stats.custoProdutosVendidos).toBe(100);
    expect(res.stats.lucroBruto).toBe(100);
    expect(res.stats.margemBruta).toBe(50);
    expect(res.semCusto.count).toBe(0);
    expect(res.semCusto.produtos).toEqual([]);
    expect(res.bestSellers[0]).toMatchObject({
      id: 'c1',
      title: 'BLVK + Xros',
      lucro: 100,
      margem: 50,
      semCusto: false,
    });
  });

  it('combo com algum componente sem custo fica fora do lucro/margem e aparece em semCusto', async () => {
    const prisma = buildPrisma([
      {
        ...baseOrder,
        id: 'o1',
        totalOrder: 111.2,
        items: [
          item({
            id: 'i1',
            isCombo: true,
            comboId: 'c1',
            productName: 'BLVK + Xros',
            price: 111.2,
            quantity: 1,
            combo: {
              name: 'BLVK + Xros',
              imageUrl: null,
              categoryId: 'cat1',
              category: { title: 'Combos' },
              items: [
                { productId: 'p1', quantity: 1, product: { costPrice: 40 } },
                { productId: 'p2', quantity: 1, product: { costPrice: null } },
              ],
            },
            comboSnapshot: {
              items: [
                { productId: 'p1', productCostPrice: 0, quantity: 1 },
                { productId: 'p2', productCostPrice: 0, quantity: 1 },
              ],
            },
          }),
        ],
      },
    ]);

    const res = await new GetDashboardStatsUseCase(prisma).execute({
      storeId: 's1',
    });
    expect(res.stats.custoProdutosVendidos).toBe(0);
    expect(res.stats.lucroBruto).toBe(0);
    expect(res.stats.margemBruta).toBeNull();
    expect(res.semCusto.count).toBe(1);
    expect(res.semCusto.receitaLiquida).toBe(111.2);
    expect(res.semCusto.produtos).toEqual([{ id: 'c1', title: 'BLVK + Xros' }]);
    expect(res.bestSellers[0]).toMatchObject({
      id: 'c1',
      lucro: null,
      margem: null,
      semCusto: true,
    });
  });
});
