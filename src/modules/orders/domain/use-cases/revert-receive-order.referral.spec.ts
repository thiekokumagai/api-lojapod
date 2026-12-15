import { RevertReceiveOrderUseCase } from './revert-receive-order.use-case';

describe('Desfazer recebimento: indicação volta a Pendente (não Cancelada)', () => {
  const build = (status: string) => {
    const order = {
      id: 'order-1',
      storeId: 'store-1',
      status,
      paymentStatus: 'PAID',
    };
    const ordersRepository = {
      findById: jest.fn().mockResolvedValue(order),
      save: jest.fn((o: unknown) => Promise.resolve(o)),
    };
    const referralsService = {
      reopenReferralForUnpaidOrder: jest.fn().mockResolvedValue(undefined),
      revertOrderReferral: jest.fn().mockResolvedValue(undefined),
    };
    const useCase = new RevertReceiveOrderUseCase(
      ordersRepository as never,
      { notifyOrderUpdated: jest.fn() } as never,
      { revertOrderLoyalty: jest.fn().mockResolvedValue(undefined) } as never,
      { get: jest.fn().mockResolvedValue(null) } as never,
      referralsService as never,
    );
    return { useCase, referralsService };
  };

  it('pedido aberto: reabre a indicação para premiar de novo quando pagar', async () => {
    const { useCase, referralsService } = build('PENDING');
    await useCase.execute('order-1');
    expect(referralsService.reopenReferralForUnpaidOrder).toHaveBeenCalledWith(
      'order-1',
    );
    expect(referralsService.revertOrderReferral).not.toHaveBeenCalled();
  });

  it('pedido cancelado: continua cancelando a indicação', async () => {
    const { useCase, referralsService } = build('CANCELLED');
    await useCase.execute('order-1');
    expect(referralsService.revertOrderReferral).toHaveBeenCalledWith(
      'order-1',
    );
    expect(
      referralsService.reopenReferralForUnpaidOrder,
    ).not.toHaveBeenCalled();
  });
});
