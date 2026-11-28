import { BadRequestException } from '@nestjs/common';
import { GetDailyCashCheckUseCase } from './get-daily-cash-check.use-case';

describe('GetDailyCashCheckUseCase', () => {
  const makeSut = (
    orders: any[],
    {
      transactions = [],
      unpaid = [],
      routes = [],
      returnLogs = [],
      returnedOrders = [],
      pixOnTerminal = false,
    }: { transactions?: any[]; unpaid?: any[]; routes?: any[]; returnLogs?: any[]; returnedOrders?: any[]; pixOnTerminal?: boolean } = {},
  ) => {
    const ordersRepo = { findPaidOrdersByPaymentDateRange: jest.fn().mockResolvedValue(orders) };
    const prisma = {
      cashTransaction: { findMany: jest.fn().mockResolvedValue(transactions) },
      // 1ª chamada: pedidos não pagos do dia; 2ª: pedidos que voltaram de rota
      order: { findMany: jest.fn().mockResolvedValueOnce(unpaid).mockResolvedValueOnce(returnedOrders) },
      courierTransaction: { findMany: jest.fn().mockResolvedValue(routes) },
      adminAuditLog: { findMany: jest.fn().mockResolvedValue(returnLogs) },
      storeSettings: { findFirst: jest.fn().mockResolvedValue({ paymentGateways: { pixOnTerminal } }) },
    };
    const sut = new GetDailyCashCheckUseCase(ordersRepo as any, prisma as any);
    return { sut, ordersRepo, prisma };
  };

  it('agrupa o recebido do dia por forma de pagamento', async () => {
    const { sut } = makeSut([
      { id: 'o1', orderNumber: 1, customerName: 'A', paymentMethod: 'Dinheiro', totalReceived: 50.1 },
      { id: 'o2', orderNumber: 2, customerName: 'B', paymentMethod: 'Dinheiro', totalReceived: 20.2 },
      { id: 'o3', orderNumber: 3, customerName: 'C', paymentMethod: 'Pix', totalReceived: 100 },
      { id: 'o4', orderNumber: 4, customerName: 'D', paymentMethod: null, totalReceived: 5 },
    ]);

    const result = await sut.execute('2026-11-28');

    expect(result.totalReceived).toBe(175.3);
    expect(result.orderCount).toBe(4);
    expect(result.methods).toEqual([
      { method: 'Pix', total: 100, orderCount: 1 },
      { method: 'Dinheiro', total: 70.3, orderCount: 2 },
      { method: 'Outros', total: 5, orderCount: 1 },
    ]);
  });

  it('busca tudo entre 00:00 e 23:59 do dia no fuso da loja', async () => {
    const { sut, ordersRepo, prisma } = makeSut([], {
      transactions: [{ id: 't1', type: 'OUTFLOW', category: 'MOTOBOY', amount: '12.5', description: 'Motoboy', date: new Date() }],
    });

    const result = await sut.execute('2026-11-28');

    const [start, end] = ordersRepo.findPaidOrdersByPaymentDateRange.mock.calls[0];
    // America/Campo_Grande = UTC-4
    expect(start.toISOString()).toBe('2026-11-28T04:00:00.000Z');
    expect(end.toISOString()).toBe('2026-11-29T03:59:59.999Z');
    const range = { gte: start, lte: end };
    expect(prisma.cashTransaction.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { date: range } }));
    expect(prisma.courierTransaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { type: 'FEE', date: range } }),
    );
    expect(result.transactions[0].amount).toBe(12.5);
  });

  it('lista os pedidos do dia não pagos e não cancelados, com o motoboy', async () => {
    const { sut, prisma } = makeSut([], {
      unpaid: [
        {
          id: 'u1', orderNumber: 7, customerName: 'Caio', paymentMethod: 'cash', status: 'DISPATCHED',
          totalOrder: '45.5', createdAt: new Date(), courierTransaction: { courier: { id: 'c1', name: 'João' } },
        },
        { id: 'u2', orderNumber: 8, customerName: 'Duda', paymentMethod: 'pix', status: 'PENDING', totalOrder: 10, createdAt: new Date(), courierTransaction: null },
      ],
    });

    const result = await sut.execute('2026-11-28');

    expect(prisma.order.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ paymentStatus: { not: 'PAID' }, status: { not: 'CANCELLED' } }),
      }),
    );
    expect(result.unpaidTotal).toBe(55.5);
    expect(result.unpaidOrders[0]).toMatchObject({ orderNumber: 7, totalOrder: 45.5, courierId: 'c1', courierName: 'João' });
    expect(result.unpaidOrders[1]).toMatchObject({ courierId: null, courierName: null });
  });

  it('traz só o resumo do que falta acertar com cada motoboy (o detalhe fica no acerto)', async () => {
    const { sut } = makeSut([], {
      routes: [
        {
          id: 'tx1', amount: 10, courier: { id: 'c1', name: 'João' },
          orders: [
            { id: 'a', orderNumber: 1, customerName: 'A', paymentMethod: 'Dinheiro', status: 'COMPLETED', paymentStatus: 'PENDING', totalOrder: 50, changeAmount: 20 },
            { id: 'b', orderNumber: 2, customerName: 'B', paymentMethod: 'credit', status: 'COMPLETED', paymentStatus: 'PENDING', totalOrder: 30, changeAmount: 0 },
            { id: 'c', orderNumber: 3, customerName: 'C', paymentMethod: 'pix', status: 'COMPLETED', paymentStatus: 'PAID', totalOrder: 40, changeAmount: 0 },
          ],
        },
      ],
    });

    const result = await sut.execute('2026-11-28');

    expect(result.couriers).toEqual([
      { courierId: 'c1', courierName: 'João', pendingCount: 2, pendingTotal: 80, pendingChange: 20, pendingCard: 30 },
    ]);
  });

  it('com Pix na maquininha, o Pix sem acerto conta como maquininha com o motoboy', async () => {
    const route = {
      id: 'tx1', amount: 10, courier: { id: 'c1', name: 'João' },
      orders: [
        { id: 'a', orderNumber: 1, customerName: 'A', paymentMethod: 'pix', status: 'COMPLETED', paymentStatus: 'PENDING', totalOrder: 40, changeAmount: 0 },
        { id: 'b', orderNumber: 2, customerName: 'B', paymentMethod: 'debit', status: 'COMPLETED', paymentStatus: 'PENDING', totalOrder: 30, changeAmount: 0 },
      ],
    };
    const off = await makeSut([], { routes: [route] }).sut.execute('2026-11-28');
    expect(off.couriers[0].pendingCard).toBe(30);
    const on = await makeSut([], { routes: [route], pixOnTerminal: true }).sut.execute('2026-11-28');
    expect(on.couriers[0].pendingCard).toBe(70);
  });

  it.each([undefined, '', '28/11/2026', '2026-13-45'])('recusa data inválida: %p', async (date) => {
    const { sut } = makeSut([]);
    await expect(sut.execute(date as any)).rejects.toBeInstanceOf(BadRequestException);
  });
});
