import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { EditCourierRouteUseCase } from './edit-courier-route.use-case';
import { GetPublicCourierRouteUseCase } from './get-public-courier-route.use-case';

const CREATED = new Date(Date.now() - 60 * 60 * 1000);

const order = (id: string, n: number, extra: Record<string, unknown> = {}) => ({
  id,
  orderNumber: n,
  status: 'CONFIRMED',
  paymentStatus: 'PENDING',
  paymentDate: null,
  ...extra,
});

const makeRoute = (orders: any[], meta: Record<string, unknown> = {}) => ({
  id: 'tx1',
  storeId: 's1',
  createdAt: CREATED,
  routeMetadata: {
    orderIds: orders.map((o) => o.id),
    stopsCoordinates: { o1: { lat: 1, lng: 1 } },
    ...meta,
  },
  orders,
});

function makeSut(route: any, candidates: any[] = [], counts: number[] = []) {
  const updateCounts = [...counts];
  const tx = {
    order: {
      updateMany: jest.fn(async (args: any) => ({
        count: updateCounts.length
          ? updateCounts.shift()
          : (args.where.id?.in?.length ?? 0),
      })),
      count: jest.fn().mockResolvedValue(0),
    },
    courierTransaction: {
      update: jest.fn().mockResolvedValue({}),
      delete: jest.fn().mockResolvedValue({}),
    },
  };
  const prisma = {
    courierTransaction: { findFirst: jest.fn().mockResolvedValue(route) },
    order: { findMany: jest.fn().mockResolvedValue(candidates) },
    $transaction: jest.fn(async (cb: any) => cb(tx)),
  };
  const events = { notifyOrderUpdated: jest.fn() };
  return {
    sut: new EditCourierRouteUseCase(prisma as any, events as any),
    prisma,
    tx,
    events,
  };
}

describe('EditCourierRouteUseCase', () => {
  it('inclui pedido livre no fim da rota e tira pedido que ainda não saiu', async () => {
    const route = makeRoute([order('o1', 1), order('o2', 2)]);
    const { sut, tx } = makeSut(route, [
      {
        id: 'o3',
        orderNumber: 3,
        status: 'PENDING',
        courierTransactionId: null,
        deliveryModality: 'DELIVERY',
      },
    ]);

    const res = await sut.editOrders({
      routeId: 'tx1',
      storeId: 's1',
      addOrderIds: ['o3'],
      removeOrderIds: ['o1'],
      stopsCoordinates: { o3: { lat: 3, lng: 3 } },
    });

    expect(res.orderIds).toEqual(['o2', 'o3']);
    expect(tx.order.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: { in: ['o1'] },
          courierTransactionId: 'tx1',
        }),
        data: { courierTransactionId: null },
      }),
    );
    expect(tx.order.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: { in: ['o3'] },
          courierTransactionId: null,
          storeId: 's1',
        }),
        data: { courierTransactionId: 'tx1' },
      }),
    );
    const meta =
      tx.courierTransaction.update.mock.calls[0][0].data.routeMetadata;
    expect(meta.stopsCoordinates).toEqual({ o3: { lat: 3, lng: 3 } });
  });

  it('só reordenar grava a nova sequência sem mexer nos pedidos', async () => {
    const route = makeRoute([order('o1', 1), order('o2', 2), order('o3', 3)]);
    const { sut, tx } = makeSut(route);

    const res = await sut.editOrders({
      routeId: 'tx1',
      storeId: 's1',
      orderedIds: ['o3', 'o1', 'o2'],
    });

    expect(res.orderIds).toEqual(['o3', 'o1', 'o2']);
    expect(tx.order.updateMany).not.toHaveBeenCalled();
    const meta =
      tx.courierTransaction.update.mock.calls[0][0].data.routeMetadata;
    expect(meta.orderIds).toEqual(['o3', 'o1', 'o2']);
  });

  it('reordenar ignora ids de fora da rota e mantém no fim o que não foi citado', async () => {
    const route = makeRoute([order('o1', 1), order('o2', 2), order('o3', 3)]);
    const { sut } = makeSut(route);

    const res = await sut.editOrders({
      routeId: 'tx1',
      storeId: 's1',
      orderedIds: ['x9', 'o2'],
    });

    expect(res.orderIds).toEqual(['o2', 'o1', 'o3']);
  });

  it('rota de outra loja não é encontrada', async () => {
    const { sut } = makeSut({
      ...makeRoute([order('o1', 1)]),
      storeId: 'outra',
    });
    await expect(
      sut.editOrders({ routeId: 'tx1', storeId: 's1', removeOrderIds: ['o1'] }),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      sut.cancel({ routeId: 'tx1', storeId: 's1' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it.each([
    ['saiu para entrega', { status: 'DISPATCHED' }],
    ['entregue', { status: 'COMPLETED' }],
    [
      'acertado com o motoboy',
      { paymentStatus: 'PAID', paymentDate: new Date() },
    ],
  ])('não tira pedido %s', async (_label, extra) => {
    const { sut, tx } = makeSut(
      makeRoute([order('o1', 1, extra), order('o2', 2)]),
    );
    await expect(
      sut.editOrders({ routeId: 'tx1', storeId: 's1', removeOrderIds: ['o1'] }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(tx.order.updateMany).not.toHaveBeenCalled();
  });

  it('pedido pago online antes da rota pode sair', async () => {
    const paidBefore = order('o1', 1, {
      paymentStatus: 'PAID',
      paymentDate: new Date(CREATED.getTime() - 1000),
    });
    const { sut } = makeSut(makeRoute([paidBefore, order('o2', 2)]));
    await expect(
      sut.editOrders({ routeId: 'tx1', storeId: 's1', removeOrderIds: ['o1'] }),
    ).resolves.toMatchObject({
      removed: 1,
    });
  });

  it('não inclui pedido que já está em outra rota ou não é entrega', async () => {
    const { sut } = makeSut(makeRoute([order('o1', 1)]), [
      {
        id: 'o3',
        orderNumber: 3,
        status: 'CONFIRMED',
        courierTransactionId: 'tx9',
        deliveryModality: 'DELIVERY',
      },
    ]);
    await expect(
      sut.editOrders({ routeId: 'tx1', storeId: 's1', addOrderIds: ['o3'] }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('tirar o último pedido pede para cancelar a rota', async () => {
    const { sut } = makeSut(makeRoute([order('o1', 1)]));
    await expect(
      sut.editOrders({ routeId: 'tx1', storeId: 's1', removeOrderIds: ['o1'] }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('se o pedido mudou ao mesmo tempo, nada é gravado', async () => {
    const { sut, tx } = makeSut(
      makeRoute([order('o1', 1), order('o2', 2)]),
      [],
      [0],
    );
    await expect(
      sut.editOrders({ routeId: 'tx1', storeId: 's1', removeOrderIds: ['o1'] }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(tx.courierTransaction.update).not.toHaveBeenCalled();
  });

  it('cancelar devolve os pedidos para o mapa e apaga a taxa', async () => {
    const { sut, tx, events } = makeSut(
      makeRoute([order('o1', 1), order('o2', 2)]),
      [],
      [2],
    );
    const res = await sut.cancel({ routeId: 'tx1', storeId: 's1' });
    expect(tx.order.updateMany).toHaveBeenCalledWith({
      where: {
        courierTransactionId: 'tx1',
        status: { in: ['PENDING', 'CONFIRMED', 'CANCELLED'] },
      },
      data: { courierTransactionId: null },
    });
    expect(tx.courierTransaction.delete).toHaveBeenCalledWith({
      where: { id: 'tx1' },
    });
    expect(res).toMatchObject({ cancelled: true, releasedOrders: 2 });
    expect(events.notifyOrderUpdated).toHaveBeenCalled();
  });

  it('não cancela rota com pedido já entregue', async () => {
    const { sut, tx } = makeSut(
      makeRoute([order('o1', 1), order('o2', 2)], {
        deliveries: { o1: { deliveredAt: 'x' } },
      }),
    );
    await expect(
      sut.cancel({ routeId: 'tx1', storeId: 's1' }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(tx.courierTransaction.delete).not.toHaveBeenCalled();
  });

  it('pedido cancelado (mesmo pago depois da rota) não trava: a rota cancela e ele só sai dela', async () => {
    const cancelled = order('o1', 7825, {
      status: 'CANCELLED',
      paymentStatus: 'PAID',
      paymentDate: new Date(),
    });
    const { sut, tx } = makeSut(
      makeRoute([cancelled, order('o2', 2)]),
      [],
      [2],
    );
    await expect(
      sut.cancel({ routeId: 'tx1', storeId: 's1' }),
    ).resolves.toMatchObject({ cancelled: true });
    // Só desvincula: não muda status nem pagamento do pedido.
    expect(tx.order.updateMany.mock.calls[0][0].data).toEqual({
      courierTransactionId: null,
    });
    expect(tx.courierTransaction.delete).toHaveBeenCalled();
  });

  it('pedido cancelado pode ser tirado da rota', async () => {
    const cancelled = order('o1', 7825, {
      status: 'CANCELLED',
      paymentStatus: 'PAID',
      paymentDate: new Date(),
    });
    const { sut } = makeSut(makeRoute([cancelled, order('o2', 2)]));
    await expect(
      sut.editOrders({ routeId: 'tx1', storeId: 's1', removeOrderIds: ['o1'] }),
    ).resolves.toMatchObject({ removed: 1 });
  });

  it.each([
    ['entregue', { status: 'COMPLETED' }, '#7825 já foi entregue'],
    ['saiu', { status: 'DISPATCHED' }, '#7825 já saiu para entrega'],
    [
      'acertado',
      { paymentStatus: 'PAID', paymentDate: new Date() },
      '#7825 já foi acertado com o motoboy',
    ],
  ])(
    'pedido %s bloqueia o cancelamento com o motivo real',
    async (_l, extra, msg) => {
      const { sut, tx } = makeSut(makeRoute([order('o1', 7825, extra)]));
      const err = await sut
        .cancel({ routeId: 'tx1', storeId: 's1' })
        .catch((e: Error) => e);
      expect(err).toBeInstanceOf(ConflictException);
      expect((err as Error).message).toContain(msg);
      expect(tx.courierTransaction.delete).not.toHaveBeenCalled();
    },
  );

  it('se o motoboy iniciou ao mesmo tempo, a rota não é apagada', async () => {
    const { sut, tx } = makeSut(makeRoute([order('o1', 1)]), [], [0]);
    tx.order.count.mockResolvedValue(1);
    await expect(
      sut.cancel({ routeId: 'tx1', storeId: 's1' }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(tx.courierTransaction.delete).not.toHaveBeenCalled();
  });

  it('login sem loja não altera nem cancela rota', async () => {
    const { sut, prisma } = makeSut(makeRoute([order('o1', 1)]));
    await expect(
      sut.cancel({ routeId: 'tx1', storeId: null }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      sut.editOrders({ routeId: 'tx1', removeOrderIds: ['o1'] }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.courierTransaction.findFirst).not.toHaveBeenCalled();
  });
});

describe('Link da rota sem chave', () => {
  const assigned = (over: Record<string, unknown> = {}) => ({
    id: 'tx1',
    publicToken: 'tok',
    courierId: 'c1',
    storeId: 's1',
    amount: 15,
    createdAt: new Date(),
    routeMetadata: { orderIds: ['o1'] },
    courier: {
      id: 'c1',
      name: 'João Silva',
      phone: '(66) 98888-7777',
      isActive: true,
    },
    store: { id: 's1', title: 'Loja', storeSettings: null },
    orders: [
      {
        id: 'o1',
        orderNumber: 1,
        status: 'CONFIRMED',
        customerName: 'Maria',
        customerPhone: '66911112222',
        street: 'Rua A',
        storeId: 's1',
        totalOrder: 10,
      },
    ],
    ...over,
  });
  const run = (route: unknown) =>
    new GetPublicCourierRouteUseCase({
      courierTransaction: { findFirst: jest.fn().mockResolvedValue(route) },
    } as any).execute('tok') as Promise<any>;

  it('rota com motoboy abre completa só com o link', async () => {
    const res = await run(assigned());
    expect(res.access).toBe('FULL');
    expect(res.orders[0]).toMatchObject({
      customerName: 'Maria',
      street: 'Rua A',
    });
  });

  it('rota sem motoboy ou com motoboy desativado fica na prévia, sem dados de cliente', async () => {
    for (const route of [
      assigned({ courierId: null, courier: null }),
      assigned({ courier: { ...assigned().courier, isActive: false } }),
    ]) {
      const res = await run(route);
      expect(res.access).toBe('PREVIEW');
      expect(res.orders[0]).not.toHaveProperty('customerName');
    }
  });
});
