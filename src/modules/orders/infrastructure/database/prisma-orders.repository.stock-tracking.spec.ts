import { PrismaOrdersRepository } from './prisma-orders.repository';
import {
  Order,
  OrderStatus,
  PaymentStatus,
} from '../../domain/entities/order.entity';

/**
 * Controle de estoque por loja + exceção por produto.
 * Produto sem controle vende sem travar nem baixar; o item guarda `stockTracked: false` para que
 * cancelar, editar e recuperar o pedido não mexam no estoque dele.
 */
type ProductTracking = Record<string, boolean | null>;

interface CreatedItem extends Record<string, unknown> {
  comboSnapshot?: { items: Array<Record<string, unknown>> };
}
interface OrderWriteArgs {
  data: Record<string, unknown> & { items?: { create: CreatedItem[] } };
}

function makeTx(opts: {
  storeDefault: boolean;
  products: ProductTracking;
  orderItems?: Record<string, unknown>[];
  orderStatus?: string;
}) {
  const items: Record<
    string,
    { id: string; productId: string; stock: number; options: [] }
  > = {
    'pi-pao': { id: 'pi-pao', productId: 'p-pao', stock: 0, options: [] },
    'pi-refri': {
      id: 'pi-refri',
      productId: 'p-refri',
      stock: 10,
      options: [],
    },
  };
  const tx = {
    productItem: {
      findUnique: jest.fn(({ where }: { where: { id: string } }) =>
        Promise.resolve(items[where.id] ?? null),
      ),
      findMany: jest.fn(({ where }: { where: { productId: string } }) =>
        Promise.resolve(
          Object.values(items).filter((i) => i.productId === where.productId),
        ),
      ),
      findFirst: jest.fn(({ where }: { where: { productId: string } }) =>
        Promise.resolve(
          Object.values(items).find((i) => i.productId === where.productId) ??
            null,
        ),
      ),
      update: jest.fn().mockResolvedValue({}),
    },
    stockMovement: {
      create: jest.fn().mockResolvedValue({ id: 'sm1' }),
      updateMany: jest.fn(),
    },
    product: {
      update: jest.fn(),
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn(({ where }: { where: { id: string } }) =>
        Promise.resolve(
          where.id in opts.products
            ? { trackStock: opts.products[where.id], isSoldByWeight: false }
            : null,
        ),
      ),
    },
    storeSettings: {
      findFirst: jest.fn().mockResolvedValue({
        trackStockDefault: opts.storeDefault,
        autoHideOutOfStock: true,
      }),
    },
    customer: {
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: 'c1' }),
      update: jest.fn(),
    },
    customerAddress: {
      findFirst: jest.fn(),
      updateMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    combo: {
      findUnique: jest.fn().mockResolvedValue({
        id: 'combo-1',
        name: 'Café da manhã',
        items: [],
      }),
      findMany: jest.fn().mockResolvedValue([]),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    comboItem: { findMany: jest.fn().mockResolvedValue([]) },
    orderBump: { update: jest.fn() },
    orderItem: { deleteMany: jest.fn() },
    order: {
      create: jest.fn(({ data }: OrderWriteArgs) =>
        Promise.resolve({
          id: 'o1',
          orderNumber: 1,
          ...data,
          items: data.items?.create ?? [],
        }),
      ),
      findUnique: jest.fn().mockResolvedValue({
        id: 'o1',
        orderNumber: 1,
        storeId: 'store-1',
        status: opts.orderStatus ?? 'PENDING',
        items: opts.orderItems ?? [],
      }),
      update: jest.fn(({ data }: OrderWriteArgs) =>
        Promise.resolve({
          id: 'o1',
          ...data,
          items: data.items?.create ?? opts.orderItems ?? [],
        }),
      ),
    },
    loyaltyRewardRedemption: {
      findFirst: jest.fn().mockResolvedValue(null),
      updateMany: jest.fn(),
    },
  };
  const prisma = {
    $transaction: jest.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
  };
  const repo = new PrismaOrdersRepository(
    prisma as never,
    { getStoreId: () => 'store-1' } as never,
  );
  return { tx, repo };
}

const productItems = [
  {
    productId: 'p-pao',
    productItemId: 'pi-pao',
    productName: 'Pão francês',
    price: 1,
    quantity: 30,
    variation: null,
  },
  {
    productId: 'p-refri',
    productItemId: 'pi-refri',
    productName: 'Refrigerante',
    price: 6,
    quantity: 2,
    variation: null,
  },
];

const comboItem = {
  isCombo: true,
  comboId: 'combo-1',
  productId: null,
  productName: 'Café da manhã',
  price: 12,
  quantity: 2,
  variation: null,
  comboSnapshot: {
    comboId: 'combo-1',
    items: [
      {
        productId: 'p-pao',
        productItemId: 'pi-pao',
        quantity: 4,
        productName: 'Pão francês',
      },
      {
        productId: 'p-refri',
        productItemId: 'pi-refri',
        quantity: 1,
        productName: 'Refrigerante',
      },
    ],
  },
};

const order = (items: unknown[]) =>
  new Order({
    storeId: 'store-1',
    customerName: 'Cliente',
    customerPhone: '',
    itemsTotal: 42,
    freight: 0,
    totalOrder: 42,
    totalReceived: 0,
    paymentType: 'entrega',
    paymentMethod: 'Dinheiro',
    status: OrderStatus.PENDING,
    paymentStatus: PaymentStatus.PENDING,
    items: JSON.parse(JSON.stringify(items)) as never,
  });

const stockUpdates = (tx: ReturnType<typeof makeTx>['tx']) =>
  (tx.productItem.update.mock.calls as Array<[unknown]>).map(([arg]) => arg);

/** Itens gravados na criação (create) ou na edição (update) do pedido. */
const writtenItems = (mockFn: jest.Mock<unknown, [OrderWriteArgs]>) =>
  mockFn.mock.calls[0][0].data.items?.create ?? [];

describe('PrismaOrdersRepository — controle de estoque por loja/produto', () => {
  it('loja sem controle: vende acima do estoque, não baixa e grava stockTracked=false', async () => {
    const { tx, repo } = makeTx({
      storeDefault: false,
      products: { 'p-pao': null, 'p-refri': true },
    });

    await repo.saveWithStockDecrement(order(productItems));

    // Pão (segue a loja = sem controle) vende 30 com estoque 0; refrigerante (forçado) baixa
    expect(stockUpdates(tx)).toEqual([
      { where: { id: 'pi-refri' }, data: { stock: { decrement: 2 } } },
    ]);
    expect(tx.stockMovement.create).toHaveBeenCalledTimes(1);
    // Não esconde o pão por estoque zerado: quem desativa é o lojista
    expect(tx.product.update).not.toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'p-pao' } }),
    );

    const created = writtenItems(tx.order.create);
    expect(created[0]).toMatchObject({
      productItemId: 'pi-pao',
      stockTracked: false,
    });
    expect(created[1]).toMatchObject({
      productItemId: 'pi-refri',
      stockTracked: true,
    });
  });

  it('loja com controle: produto marcado "não controlar" vende sem travar', async () => {
    const { tx, repo } = makeTx({
      storeDefault: true,
      products: { 'p-pao': false, 'p-refri': null },
    });

    await repo.saveWithStockDecrement(order(productItems));

    expect(stockUpdates(tx)).toEqual([
      { where: { id: 'pi-refri' }, data: { stock: { decrement: 2 } } },
    ]);
  });

  it('loja com controle: produto que segue a loja sem saldo continua travando', async () => {
    const { repo } = makeTx({
      storeDefault: true,
      products: { 'p-pao': null, 'p-refri': null },
    });

    await expect(
      repo.saveWithStockDecrement(order(productItems)),
    ).rejects.toThrow(/Estoque insuficiente/);
  });

  it('o stockTracked enviado pelo cliente é ignorado', async () => {
    const { tx, repo } = makeTx({
      storeDefault: true,
      products: { 'p-refri': null },
    });

    await repo.saveWithStockDecrement(
      order([{ ...productItems[1], stockTracked: false }]),
    );

    expect(stockUpdates(tx)).toHaveLength(1);
    const created = writtenItems(tx.order.create);
    expect(created[0]).toMatchObject({ stockTracked: true });
  });

  it('combo: componente sem controle não baixa e fica marcado no snapshot', async () => {
    const { tx, repo } = makeTx({
      storeDefault: false,
      products: { 'p-pao': null, 'p-refri': true },
    });

    await repo.saveWithStockDecrement(order([comboItem]));

    expect(stockUpdates(tx)).toEqual([
      { where: { id: 'pi-refri' }, data: { stock: { decrement: 2 } } },
    ]);
    const snapshot = writtenItems(tx.order.create)[0].comboSnapshot!;
    expect(snapshot.items[0].stockTracked).toBe(false);
    expect(snapshot.items[1]).not.toHaveProperty('stockTracked');
  });

  it('cancelamento: não devolve estoque de item nem de componente sem controle', async () => {
    const { tx, repo } = makeTx({
      storeDefault: true,
      products: {},
      orderItems: [
        {
          id: 'i1',
          productId: 'p-pao',
          productItemId: 'pi-pao',
          quantity: 30,
          stockTracked: false,
          price: '1',
        },
        {
          id: 'i2',
          productId: 'p-refri',
          productItemId: 'pi-refri',
          quantity: 2,
          stockTracked: true,
          price: '6',
        },
        {
          id: 'i3',
          isCombo: true,
          comboId: 'combo-1',
          quantity: 2,
          price: '12',
          stockTracked: true,
          comboSnapshot: {
            items: [
              {
                productId: 'p-pao',
                productItemId: 'pi-pao',
                quantity: 4,
                stockTracked: false,
              },
              { productId: 'p-refri', productItemId: 'pi-refri', quantity: 1 },
            ],
          },
        },
      ],
    });

    await repo.cancelAndRestoreStock('o1');

    expect(stockUpdates(tx)).toEqual([
      { where: { id: 'pi-refri' }, data: { stock: { increment: 2 } } },
      { where: { id: 'pi-refri' }, data: { stock: { increment: 2 } } },
    ]);
    // O pão desativado à mão não volta a aparecer por causa do cancelamento
    expect(tx.product.update).not.toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'p-pao' } }),
    );
  });

  it('recuperar pedido cancelado: não baixa de novo o item sem controle', async () => {
    const { tx, repo } = makeTx({
      storeDefault: true,
      products: {},
      orderStatus: 'CANCELLED',
      orderItems: [
        {
          id: 'i1',
          productId: 'p-pao',
          productItemId: 'pi-pao',
          quantity: 30,
          stockTracked: false,
          price: '1',
        },
        {
          id: 'i2',
          productId: 'p-refri',
          productItemId: 'pi-refri',
          quantity: 2,
          stockTracked: true,
          price: '6',
        },
      ],
    });

    await repo.recoverAndDecrementStock('o1', OrderStatus.PENDING);

    expect(stockUpdates(tx)).toEqual([
      { where: { id: 'pi-refri' }, data: { stock: { decrement: 2 } } },
    ]);
  });

  it('edição: devolve só o que foi baixado e recalcula o controle dos itens novos', async () => {
    const { tx, repo } = makeTx({
      storeDefault: false,
      products: { 'p-pao': null, 'p-refri': true },
      orderItems: [
        {
          id: 'i1',
          productId: 'p-pao',
          productItemId: 'pi-pao',
          quantity: 10,
          stockTracked: false,
          price: '1',
        },
        {
          id: 'i2',
          productId: 'p-refri',
          productItemId: 'pi-refri',
          quantity: 1,
          stockTracked: true,
          price: '6',
        },
      ],
    });

    await repo.updateWithStockAdjustment('o1', order(productItems));

    expect(stockUpdates(tx)).toEqual([
      { where: { id: 'pi-refri' }, data: { stock: { increment: 1 } } },
      { where: { id: 'pi-refri' }, data: { stock: { decrement: 2 } } },
    ]);
    const created = writtenItems(tx.order.update);
    expect(created[0]).toMatchObject({ stockTracked: false });
    expect(created[1]).toMatchObject({ stockTracked: true });
  });
});
