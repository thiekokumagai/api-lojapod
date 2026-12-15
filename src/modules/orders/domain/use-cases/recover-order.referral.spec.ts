import { UpdateOrderStatusUseCase } from './update-order-status.use-case';
import { OrderStatus, PaymentStatus } from '../entities/order.entity';

function build(notice: string | null) {
  const repo = {
    findById: jest.fn().mockResolvedValue({
      id: 'o1',
      storeId: 'store-1',
      status: OrderStatus.CANCELLED,
      paymentStatus: PaymentStatus.PENDING,
      items: [],
    }),
    recoverAndDecrementStock: jest.fn((id: string, status: OrderStatus) =>
      Promise.resolve({
        id,
        storeId: 'store-1',
        status,
        paymentStatus: PaymentStatus.PENDING,
        items: [],
      }),
    ),
    save: jest.fn((o: Record<string, unknown>) => Promise.resolve({ ...o })),
  };
  const referrals = {
    reactivateReferralForRecoveredOrder: jest.fn().mockResolvedValue(notice),
    rewardReferralForOrder: jest.fn().mockResolvedValue(undefined),
    revertOrderReferral: jest.fn(),
  };
  const useCase = new UpdateOrderStatusUseCase(
    repo as never,
    { get: jest.fn().mockResolvedValue(null) } as never,
    {
      server: { emit: jest.fn() },
      notifyOrderUpdated: jest.fn(),
      notifyCatalogRefresh: jest.fn(),
    } as never,
    {
      revertOrderLoyalty: jest.fn(),
      processOrderCompleted: jest.fn().mockResolvedValue(undefined),
      markRedemptionDeliveredByOrderId: jest.fn().mockResolvedValue(undefined),
    } as never,
    {} as never,
    referrals as never,
  );
  return { useCase, referrals };
}

describe('UpdateOrderStatusUseCase: recuperar pedido cancelado com indicação', () => {
  it('recuperar reativa a indicação e pagar em seguida premia', async () => {
    const { useCase, referrals } = build(null);
    const order = await useCase.execute('o1', {
      status: OrderStatus.PENDING,
      paymentStatus: PaymentStatus.PAID,
    });

    expect(referrals.reactivateReferralForRecoveredOrder).toHaveBeenCalledWith(
      'o1',
    );
    expect(referrals.rewardReferralForOrder).toHaveBeenCalledWith('o1');
    expect(
      referrals.reactivateReferralForRecoveredOrder.mock.invocationCallOrder[0],
    ).toBeLessThan(
      referrals.rewardReferralForOrder.mock.invocationCallOrder[0],
    );
    expect(referrals.revertOrderReferral).not.toHaveBeenCalled();
    expect(order.referralNotice).toBeUndefined();
  });

  it('indicação que não cabe mais: a resposta traz o motivo para o admin', async () => {
    const notice =
      'Indicação continua cancelada: quem indicou já atingiu o limite de indicações do mês.';
    const { useCase } = build(notice);
    const order = await useCase.execute('o1', { status: OrderStatus.PENDING });
    expect(order.referralNotice).toBe(notice);
  });
});
