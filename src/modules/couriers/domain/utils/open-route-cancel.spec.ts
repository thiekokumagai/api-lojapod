import { releaseCancelledOrderFromOpenRoute } from './open-route-cancel';

const openRoute = (over: Record<string, unknown> = {}) => ({
  id: 'tx1',
  type: 'FEE',
  courierId: null,
  storeId: 's1',
  routeMetadata: {
    status: 'OPEN',
    orderIds: ['o1', 'o2'],
    stopsCoordinates: {
      __store__: { lat: 1, lng: 1 },
      o1: { lat: 2, lng: 2 },
      o2: { lat: 3, lng: 3 },
    },
    returnToStore: true,
  },
  ...over,
});

function makePrisma(
  route: unknown,
  opts: { claimed?: number; activeLeft?: number } = {},
) {
  const tx = {
    courierTransaction: {
      findUnique: jest.fn().mockResolvedValue(route),
      updateMany: jest.fn().mockResolvedValue({ count: opts.claimed ?? 1 }),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    order: {
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      count: jest.fn().mockResolvedValue(opts.activeLeft ?? 1),
    },
  };
  const prisma = {
    $transaction: jest.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
  };
  return { prisma: prisma as any, tx };
}

describe('releaseCancelledOrderFromOpenRoute', () => {
  it('rota aberta com outros pedidos: tira o pedido da rota e do metadata, sem apagar a rota', async () => {
    const { prisma, tx } = makePrisma(openRoute(), { activeLeft: 1 });

    const res = await releaseCancelledOrderFromOpenRoute(prisma, 'o1', 'tx1');

    expect(res).toEqual({
      released: true,
      routeDeleted: false,
      transactionId: 'tx1',
      storeId: 's1',
    });
    const update = tx.courierTransaction.updateMany.mock.calls[0][0];
    expect(update.where).toEqual({ id: 'tx1', courierId: null });
    expect(update.data.routeMetadata.orderIds).toEqual(['o2']);
    expect(update.data.routeMetadata.stopsCoordinates).not.toHaveProperty('o1');
    expect(update.data.routeMetadata.stopsCoordinates).toHaveProperty(
      '__store__',
    );
    expect(update.data.routeMetadata.returnToStore).toBe(true);
    expect(tx.order.updateMany).toHaveBeenCalledWith({
      where: { id: 'o1', courierTransactionId: 'tx1' },
      data: { courierTransactionId: null },
    });
    expect(tx.courierTransaction.deleteMany).not.toHaveBeenCalled();
  });

  it('último pedido ativo: a rota vazia é apagada', async () => {
    const { prisma, tx } = makePrisma(openRoute(), { activeLeft: 0 });

    const res = await releaseCancelledOrderFromOpenRoute(prisma, 'o1', 'tx1');

    expect(res.routeDeleted).toBe(true);
    expect(tx.order.updateMany).toHaveBeenLastCalledWith({
      where: { courierTransactionId: 'tx1' },
      data: { courierTransactionId: null },
    });
    expect(tx.courierTransaction.deleteMany).toHaveBeenCalledWith({
      where: { id: 'tx1', courierId: null },
    });
  });

  it('rota com motoboy: não mexe em nada (o pedido cancelado fica na rota para ajustar a taxa)', async () => {
    const { prisma, tx } = makePrisma(openRoute({ courierId: 'c1' }));

    const res = await releaseCancelledOrderFromOpenRoute(prisma, 'o1', 'tx1');

    expect(res.released).toBe(false);
    expect(tx.courierTransaction.updateMany).not.toHaveBeenCalled();
    expect(tx.order.updateMany).not.toHaveBeenCalled();
  });

  it('motoboy aceitou no mesmo instante: a gravação condicional não pega e nada muda', async () => {
    const { prisma, tx } = makePrisma(openRoute(), { claimed: 0 });

    const res = await releaseCancelledOrderFromOpenRoute(prisma, 'o1', 'tx1');

    expect(res.released).toBe(false);
    expect(tx.order.updateMany).not.toHaveBeenCalled();
    expect(tx.courierTransaction.deleteMany).not.toHaveBeenCalled();
  });

  it('sem rota ou lançamento que não é taxa: nada a fazer', async () => {
    const none = makePrisma(null);
    expect(
      (await releaseCancelledOrderFromOpenRoute(none.prisma, 'o1', 'tx1'))
        .released,
    ).toBe(false);

    const payment = makePrisma(openRoute({ type: 'PAYMENT' }));
    expect(
      (await releaseCancelledOrderFromOpenRoute(payment.prisma, 'o1', 'tx1'))
        .released,
    ).toBe(false);

    const noTx = makePrisma(openRoute());
    expect(
      (await releaseCancelledOrderFromOpenRoute(noTx.prisma, 'o1', null))
        .released,
    ).toBe(false);
    expect(noTx.prisma.$transaction).not.toHaveBeenCalled();
  });
});
