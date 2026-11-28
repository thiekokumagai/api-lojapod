import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { ORDER_RETURNED_FROM_ROUTE, ReturnOrderFromRouteUseCase } from './return-order-from-route.use-case';

describe('ReturnOrderFromRouteUseCase', () => {
  const baseOrder = {
    id: 'o1',
    orderNumber: 42,
    status: 'DISPATCHED',
    storeId: 's1',
    courierTransactionId: 'tx1',
    courierTransaction: { id: 'tx1', type: 'FEE', courierId: 'c1' },
  };

  const makeSut = (order: any = baseOrder, updatedCount = 1) => {
    const tx = {
      order: {
        updateMany: jest.fn().mockResolvedValue({ count: updatedCount }),
        findFirst: jest.fn().mockResolvedValue({ id: 'o1', storeId: 's1' }),
      },
      adminAuditLog: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma = {
      order: { findFirst: jest.fn().mockResolvedValue(order) },
      $transaction: jest.fn(async (cb: any) => cb(tx)),
    };
    const events = { notifyOrderUpdated: jest.fn() };
    const sut = new ReturnOrderFromRouteUseCase(prisma as any, events as any);
    return { sut, prisma, tx, events };
  };

  it('tira o pedido da rota, volta para Em preparo, não mexe no pagamento e registra o retorno', async () => {
    const { sut, prisma, tx, events } = makeSut();

    const result = await sut.execute({ orderId: 'o1', storeId: 's1', actorId: 'u1' });

    expect(prisma.order.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'o1', storeId: 's1' } }));
    expect(tx.order.updateMany).toHaveBeenCalledWith({
      where: { id: 'o1', courierTransactionId: 'tx1', status: 'DISPATCHED' },
      data: { courierTransactionId: null, status: 'CONFIRMED' },
    });
    // Pagamento e entrega não são tocados
    const data = tx.order.updateMany.mock.calls[0][0].data;
    expect(data).not.toHaveProperty('paymentStatus');
    expect(tx.adminAuditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: ORDER_RETURNED_FROM_ROUTE,
        storeId: 's1',
        actorId: 'u1',
        after: { orderId: 'o1', orderNumber: 42, courierTransactionId: 'tx1', courierId: 'c1', previousStatus: 'DISPATCHED' },
      }),
    });
    expect(events.notifyOrderUpdated).toHaveBeenCalled();
    expect(result).toMatchObject({ status: 'CONFIRMED', courierTransactionId: null });
  });

  it('pedido que ainda nem tinha saído mantém a situação, só sai da rota', async () => {
    const { sut, tx } = makeSut({ ...baseOrder, status: 'PENDING' });
    await sut.execute({ orderId: 'o1', storeId: 's1' });
    expect(tx.order.updateMany.mock.calls[0][0].data).toEqual({ courierTransactionId: null, status: 'PENDING' });
  });

  it('recusa pedido entregue ou cancelado', async () => {
    await expect(makeSut({ ...baseOrder, status: 'COMPLETED' }).sut.execute({ orderId: 'o1' })).rejects.toBeInstanceOf(
      ConflictException,
    );
    await expect(makeSut({ ...baseOrder, status: 'CANCELLED' }).sut.execute({ orderId: 'o1' })).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('recusa pedido fora de rota e pedido de outra loja', async () => {
    const noRoute = makeSut({ ...baseOrder, courierTransactionId: null, courierTransaction: null });
    await expect(noRoute.sut.execute({ orderId: 'o1' })).rejects.toBeInstanceOf(BadRequestException);

    const notFound = makeSut(null);
    await expect(notFound.sut.execute({ orderId: 'o1', storeId: 'outra' })).rejects.toBeInstanceOf(NotFoundException);
  });

  it('não sobrescreve se o pedido mudou ao mesmo tempo em outra tela', async () => {
    const { sut, tx } = makeSut(baseOrder, 0);
    await expect(sut.execute({ orderId: 'o1' })).rejects.toBeInstanceOf(ConflictException);
    expect(tx.adminAuditLog.create).not.toHaveBeenCalled();
  });
});
