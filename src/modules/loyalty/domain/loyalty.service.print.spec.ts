import { LoyaltyService } from './loyalty.service';

describe('LoyaltyService.getOrderLoyaltyStatus (api-lojapod)', () => {
  function makeService() {
    const prisma: any = {
      loyaltyProgram: { findUnique: jest.fn() },
      loyaltyCard: { findUnique: jest.fn(), findFirst: jest.fn() },
      loyaltyTransaction: { findFirst: jest.fn().mockResolvedValue(null) },
      loyaltyRewardRedemption: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const tenantContextService: any = { getStoreId: jest.fn().mockReturnValue('store-1') };
    const eventsGateway: any = { emitToStore: jest.fn() };
    const service = new LoyaltyService(prisma, tenantContextService, eventsGateway);
    return { service, prisma };
  }

  const pointsProgram = {
    isActive: true,
    type: 'POINTS_DISCOUNT',
    stampsRequired: 10,
    rewardText: 'Desconto',
    minOrderValue: 30,
    pointsPerReal: 1,
    cashbackPercent: 5,
  };

  it('returns null when program is inactive', async () => {
    const { service, prisma } = makeService();
    prisma.loyaltyProgram.findUnique.mockResolvedValue({ isActive: false, type: 'FREE_PRODUCT' });
    expect(await service.getOrderLoyaltyStatus('67999998888', 'store-1')).toBeNull();
  });

  it('returns zeroed NEW status when program is active and customer has no card yet', async () => {
    const { service, prisma } = makeService();
    prisma.loyaltyProgram.findUnique.mockResolvedValue({
      isActive: true,
      type: 'FREE_PRODUCT',
      stampsRequired: 10,
      rewardText: 'Ganhe 1 Pod',
    });
    prisma.loyaltyCard.findUnique.mockResolvedValue(null);
    prisma.loyaltyCard.findFirst.mockResolvedValue(null);

    const status = await service.getOrderLoyaltyStatus('67999998888', 'store-1');
    expect(status).toEqual({
      programType: 'FREE_PRODUCT',
      rewardText: 'Ganhe 1 Pod',
      currentStamps: 0,
      stampsRequired: 10,
      pointsBalance: 0,
      cashbackBalance: 0,
      totalCompleted: 0,
      currentTierPercent: 0,
      status: 'NEW',
      pendingStamps: 0,
      pendingPoints: 0,
      pendingCashback: 0,
      orderEarned: false,
    });
  });

  it('returns null on DB error (best-effort, never throws)', async () => {
    const { service, prisma } = makeService();
    prisma.loyaltyProgram.findUnique.mockRejectedValue(new Error('DB offline'));
    expect(await service.getOrderLoyaltyStatus('67999998888', 'store-1')).toBeNull();
  });

  describe('previsão do pedido (pending)', () => {
    it('cliente novo: saldo 0 e quanto o pedido vai render', async () => {
      const { service, prisma } = makeService();
      prisma.loyaltyProgram.findUnique.mockResolvedValue(pointsProgram);
      prisma.loyaltyCard.findUnique.mockResolvedValue(null);
      prisma.loyaltyCard.findFirst.mockResolvedValue(null);

      const status = await service.getOrderLoyaltyStatus('67999998888', 'store-1', {
        id: 'order-1',
        totalOrder: 45.4,
        status: 'PENDING',
      });

      expect(status).toMatchObject({
        status: 'NEW',
        pointsBalance: 0,
        pendingStamps: 1,
        pendingPoints: 45,
        pendingCashback: 2.27,
      });
      expect(prisma.loyaltyTransaction.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ storeId: 'store-1', orderId: 'order-1' }),
        }),
      );
    });

    it('pedido já creditado (reimpressão): pendente zero para não somar duas vezes', async () => {
      const { service, prisma } = makeService();
      prisma.loyaltyProgram.findUnique.mockResolvedValue(pointsProgram);
      prisma.loyaltyCard.findUnique.mockResolvedValue({
        status: 'ACTIVE',
        currentStamps: 1,
        pointsBalance: 45,
        cashbackBalance: 0,
        totalCompleted: 0,
        expiresAt: null,
      });
      prisma.loyaltyTransaction.findFirst.mockResolvedValue({ id: 'tx-1' });

      const status = await service.getOrderLoyaltyStatus('67999998888', 'store-1', {
        id: 'order-1',
        totalOrder: 45,
        status: 'COMPLETED',
      });

      expect(status).toMatchObject({
        pointsBalance: 45,
        pendingStamps: 0,
        pendingPoints: 0,
        orderEarned: true,
      });
    });

    it('pedido abaixo do mínimo não pontua', async () => {
      const { service, prisma } = makeService();
      prisma.loyaltyProgram.findUnique.mockResolvedValue(pointsProgram);
      prisma.loyaltyCard.findUnique.mockResolvedValue(null);
      prisma.loyaltyCard.findFirst.mockResolvedValue(null);

      const status = await service.getOrderLoyaltyStatus('67999998888', 'store-1', {
        id: 'order-1',
        totalOrder: 29.9,
      });

      expect(status).toMatchObject({ pendingStamps: 0, pendingPoints: 0, pendingCashback: 0 });
      expect(prisma.loyaltyTransaction.findFirst).not.toHaveBeenCalled();
    });

    it('pedido com brinde descartável não pontua; desconto progressivo pontua', async () => {
      const { service, prisma } = makeService();
      prisma.loyaltyProgram.findUnique.mockResolvedValue(pointsProgram);
      prisma.loyaltyCard.findUnique.mockResolvedValue(null);
      prisma.loyaltyCard.findFirst.mockResolvedValue(null);
      const order = { id: 'order-1', totalOrder: 50 };

      prisma.loyaltyRewardRedemption.findFirst.mockResolvedValueOnce({ rewardType: 'FREE_PRODUCT' });
      expect(await service.getOrderLoyaltyStatus('67999998888', 'store-1', order)).toMatchObject({
        pendingStamps: 0,
      });

      prisma.loyaltyRewardRedemption.findFirst.mockResolvedValueOnce({ rewardType: 'PROGRESSIVE_DISCOUNT' });
      expect(await service.getOrderLoyaltyStatus('67999998888', 'store-1', order)).toMatchObject({
        pendingStamps: 1,
        pendingPoints: 50,
      });
    });

    it('pedido cancelado não mostra previsão', async () => {
      const { service, prisma } = makeService();
      prisma.loyaltyProgram.findUnique.mockResolvedValue(pointsProgram);
      prisma.loyaltyCard.findUnique.mockResolvedValue(null);
      prisma.loyaltyCard.findFirst.mockResolvedValue(null);

      const status = await service.getOrderLoyaltyStatus('67999998888', 'store-1', {
        id: 'order-1',
        totalOrder: 80,
        status: 'CANCELLED',
      });

      expect(status).toMatchObject({ pendingPoints: 0 });
    });
  });
});
