import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { ReceiveCourierOrdersUseCase } from './receive-courier-orders.use-case';

const dbOrder = (id: string, n: number, extra: Record<string, unknown> = {}) => ({
  id,
  orderNumber: n,
  storeId: 's1',
  customerName: `C${n}`,
  customerPhone: '67999999999',
  status: 'COMPLETED',
  paymentStatus: 'PENDING',
  paymentMethod: 'Dinheiro',
  courierTransactionId: 'tx1',
  courierTransaction: { type: 'FEE' },
  itemsTotal: '50',
  freight: '5',
  paymentDiscount: '0',
  installmentSurcharge: '0',
  couponDiscount: '0',
  couponFreightDiscount: '0',
  receiptDiscount: '0',
  receiptSurcharge: '0',
  ...extra,
});

describe('ReceiveCourierOrdersUseCase', () => {
  const makeSut = (orders: any[], counts: number[] = []) => {
    const tx = { order: { updateMany: jest.fn() } };
    orders.forEach((_, i) => tx.order.updateMany.mockResolvedValueOnce({ count: counts[i] ?? 1 }));
    const prisma = {
      order: { findMany: jest.fn().mockResolvedValue(orders) },
      storeSettings: { findFirst: jest.fn().mockResolvedValue({ paymentRules: [{ paymentMethod: 'pix', type: 'discount', value: 10 }] }) },
      $transaction: jest.fn(async (cb: any) => cb(tx)),
    };
    const events = { notifyOrderUpdated: jest.fn() };
    const loyalty = { processOrderCompleted: jest.fn().mockResolvedValue(undefined) };
    const sut = new ReceiveCourierOrdersUseCase(prisma as any, events as any, loyalty as any);
    return { sut, prisma, tx, events, loyalty };
  };

  it('dá baixa em todos numa transação, com a forma trocada quando informada', async () => {
    const { sut, prisma, tx, events, loyalty } = makeSut([dbOrder('a', 1), dbOrder('b', 2)]);

    const res = await sut.execute({ items: [{ orderId: 'a' }, { orderId: 'b', paymentMethod: 'pix' }], storeId: 's1' });

    expect(prisma.order.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: { in: ['a', 'b'] }, storeId: 's1' } }));
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    const [first, second] = tx.order.updateMany.mock.calls.map((c) => c[0]);
    expect(first.where).toEqual({ id: 'a', paymentStatus: 'PENDING', status: { not: 'CANCELLED' }, courierTransactionId: 'tx1' });
    expect(first.data).toMatchObject({ paymentStatus: 'PAID', paymentMethod: 'Dinheiro', totalReceived: 55, paymentType: 'entrega' });
    expect(first.data.paymentDate).toBeInstanceOf(Date);
    // Pix: 10% de desconto sobre os itens (50) = 5
    expect(second.data).toMatchObject({ paymentMethod: 'pix', paymentDiscount: 5, totalOrder: 50, totalReceived: 50, paymentType: 'online' });
    expect(res).toMatchObject({ total: 105 });
    expect(events.notifyOrderUpdated).toHaveBeenCalledTimes(2);
    expect(loyalty.processOrderCompleted).toHaveBeenCalledTimes(2);
  });

  it('loja com Pix na maquininha: Pix recebido fica como pagamento na entrega', async () => {
    const { sut, prisma, tx } = makeSut([dbOrder('a', 1, { paymentMethod: 'pix' })]);
    prisma.storeSettings.findFirst.mockResolvedValue({ paymentRules: [], paymentGateways: { pixOnTerminal: true } });
    await sut.execute({ items: [{ orderId: 'a' }] });
    expect(tx.order.updateMany.mock.calls[0][0].data).toMatchObject({ paymentMethod: 'pix', paymentType: 'entrega' });
  });

  it('não grava nada se algum pedido já foi recebido, está cancelado ou fora de rota', async () => {
    for (const bad of [
      dbOrder('b', 2, { paymentStatus: 'PAID' }),
      dbOrder('b', 2, { status: 'CANCELLED' }),
      dbOrder('b', 2, { courierTransactionId: null, courierTransaction: null }),
    ]) {
      const { sut, prisma } = makeSut([dbOrder('a', 1), bad]);
      await expect(sut.execute({ items: [{ orderId: 'a' }, { orderId: 'b' }] })).rejects.toBeInstanceOf(ConflictException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    }
  });

  it('pedido de outra loja ou inexistente: 404 e nada gravado', async () => {
    const { sut, prisma } = makeSut([dbOrder('a', 1)]);
    await expect(sut.execute({ items: [{ orderId: 'a' }, { orderId: 'zz' }], storeId: 's1' })).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('se um pedido mudou durante a gravação, a transação inteira falha (nada de fidelidade nem aviso)', async () => {
    const { sut, events, loyalty } = makeSut([dbOrder('a', 1), dbOrder('b', 2)], [1, 0]);
    await expect(sut.execute({ items: [{ orderId: 'a' }, { orderId: 'b' }] })).rejects.toThrow(/mudou durante o acerto/);
    expect(events.notifyOrderUpdated).not.toHaveBeenCalled();
    expect(loyalty.processOrderCompleted).not.toHaveBeenCalled();
  });

  it('recusa lista vazia ou pedido repetido', async () => {
    const { sut } = makeSut([dbOrder('a', 1)]);
    await expect(sut.execute({ items: [] })).rejects.toBeInstanceOf(BadRequestException);
    await expect(sut.execute({ items: [{ orderId: 'a' }, { orderId: 'a' }] })).rejects.toBeInstanceOf(BadRequestException);
  });
});
