import { findReturnedOrders, groupCourierDay, summarizeCourierDay } from './courier-day';

const order = (n: number, paymentMethod: string, status: string, totalOrder: number, extra: Record<string, unknown> = {}) => ({
  id: `o${n}`,
  orderNumber: n,
  customerName: `C${n}`,
  paymentMethod,
  status,
  paymentStatus: 'PENDING',
  totalOrder,
  changeAmount: 0,
  ...extra,
});

describe('courier-day', () => {
  const joao = { id: 'c1', name: 'João' };

  it('agrupa as rotas do dia por motoboy, sem cancelados, com a forma canônica', () => {
    const result = groupCourierDay([
      { id: 'tx1', amount: '10', courier: joao, orders: [order(1, 'Dinheiro', 'COMPLETED', 50), order(2, 'Cartão de Crédito', 'COMPLETED', 30)] },
      { id: 'tx2', amount: 8, courier: joao, orders: [order(3, 'cash', 'CANCELLED', 99)] },
      { id: 'tx3', amount: 12, courier: { id: 'c2', name: 'Ana' }, orders: [order(4, 'debito', 'COMPLETED', 40)] },
    ]);

    expect(result.map((c) => c.courierName)).toEqual(['Ana', 'João']);
    expect(result[1]).toMatchObject({ routeCount: 2, feeTotal: 18 });
    expect(result[1].orders.map((o) => [o.orderNumber, o.method, o.isCash])).toEqual([
      [1, 'cash', true],
      [2, 'credit', false],
    ]);
    expect(result[0].orders[0].method).toBe('debit');
  });

  it('pedido que voltou fica separado; se já saiu de novo com o mesmo motoboy, aparece só na rota nova', () => {
    const voltou = order(7, 'Dinheiro', 'CONFIRMED', 60, { changeAmount: 40 });
    const result = groupCourierDay(
      [
        { id: 'tx1', amount: 10, courier: joao, orders: [order(1, 'Dinheiro', 'COMPLETED', 50)] },
        { id: 'tx2', amount: 10, courier: joao, orders: [order(8, 'pix', 'DISPATCHED', 20)] },
      ],
      [
        { courierTransactionId: 'tx1', order: voltou },
        { courierTransactionId: 'tx1', order: voltou }, // registro repetido não conta duas vezes
        { courierTransactionId: 'tx1', order: order(8, 'pix', 'DISPATCHED', 20) }, // já está na tx2
        { courierTransactionId: 'tx-de-outra-loja', order: order(9, 'cash', 'CONFIRMED', 99) },
      ],
    );
    expect(result[0].returnedOrders.map((o) => o.orderNumber)).toEqual([7]);
  });

  it('resumo: sem baixa, valor e troco ainda com o motoboy (inclui o troco dos que voltaram até acertar tudo)', () => {
    const [day] = groupCourierDay(
      [
        {
          id: 'tx1', amount: 10, courier: joao,
          orders: [
            order(1, 'Dinheiro', 'COMPLETED', 50, { changeAmount: 20 }),
            order(2, 'credit', 'COMPLETED', 30),
            order(3, 'pix', 'COMPLETED', 40, { paymentStatus: 'PAID' }),
          ],
        },
      ],
      [{ courierTransactionId: 'tx1', order: order(7, 'cash', 'CONFIRMED', 60, { changeAmount: 15 }) }],
    );
    expect(summarizeCourierDay(day)).toEqual({ courierId: 'c1', courierName: 'João', pendingCount: 2, pendingTotal: 80, pendingChange: 35, pendingCard: 30 });

    // Tudo acertado: troco dos que voltaram é dado como devolvido
    const settled = { ...day, orders: day.orders.map((o) => ({ ...o, paymentStatus: 'PAID' })) };
    expect(summarizeCourierDay(settled)).toMatchObject({ pendingCount: 0, pendingTotal: 0, pendingChange: 0 });
  });

  it('busca os retornos só das rotas informadas', async () => {
    const prisma = {
      adminAuditLog: {
        findMany: jest.fn().mockResolvedValue([
          { after: { orderId: 'o7', courierTransactionId: 'tx1' } },
          { after: { orderId: 'x', courierTransactionId: 'outra' } },
          { after: null },
        ]),
      },
      order: { findMany: jest.fn().mockResolvedValue([order(7, 'cash', 'CONFIRMED', 60)]) },
    };
    const since = new Date('2026-11-28T04:00:00Z');

    const res = await findReturnedOrders(prisma, [{ id: 'tx1' }], since);

    expect(prisma.adminAuditLog.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { action: 'ORDER_RETURNED_FROM_ROUTE', createdAt: { gte: since } } }),
    );
    expect(prisma.order.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: { in: ['o7'] } } }));
    expect(res).toHaveLength(1);
    expect(await findReturnedOrders(prisma, [], since)).toEqual([]);
  });
});

describe('groupCourierDay com rota compartilhada', () => {
  it('ignora rotas abertas (sem motoboy) no acerto do dia', () => {
    const days = groupCourierDay([
      {
        id: 'tx-open',
        amount: 20,
        courier: null,
        orders: [{ id: 'o-open', orderNumber: 1, customerName: 'A', status: 'CONFIRMED', paymentStatus: 'PENDING', totalOrder: 50 }],
      },
      {
        id: 'tx-1',
        amount: 25,
        courier: { id: 'c-1', name: 'Carlos' },
        routeMetadata: { deliveries: { 'o-1': { deliveredAt: '2026-12-01T12:00:00Z', paymentMethod: 'credit' } } },
        orders: [{ id: 'o-1', orderNumber: 2, customerName: 'B', paymentMethod: 'cash', status: 'COMPLETED', paymentStatus: 'PENDING', totalOrder: 80 }],
      },
    ]);

    expect(days).toHaveLength(1);
    expect(days[0].courierId).toBe('c-1');
  });
});
