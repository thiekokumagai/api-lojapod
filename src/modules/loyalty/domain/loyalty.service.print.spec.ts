import { LoyaltyService } from './loyalty.service';

describe('LoyaltyService.getOrderLoyaltyStatus (api-lojapod)', () => {
  function makeService() {
    const prisma: any = {
      loyaltyProgram: { findUnique: jest.fn() },
      loyaltyCard: { findUnique: jest.fn(), findFirst: jest.fn() },
    };
    const tenantContextService: any = { getStoreId: jest.fn().mockReturnValue('store-1') };
    const eventsGateway: any = { emitToStore: jest.fn() };
    const service = new LoyaltyService(prisma, tenantContextService, eventsGateway);
    return { service, prisma };
  }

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
    });
  });

  it('returns null on DB error (best-effort, never throws)', async () => {
    const { service, prisma } = makeService();
    prisma.loyaltyProgram.findUnique.mockRejectedValue(new Error('DB offline'));
    expect(await service.getOrderLoyaltyStatus('67999998888', 'store-1')).toBeNull();
  });
});
