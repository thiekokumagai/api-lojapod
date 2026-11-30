import { BadRequestException } from '@nestjs/common';
import { LoyaltyService } from './loyalty.service';

describe('LoyaltyService — bugs, sobra de selos e grantReward (api-lojapod)', () => {
  function makeService() {
    const prisma: any = {
      loyaltyProgram: { findUnique: jest.fn(), create: jest.fn() },
      loyaltyCard: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
        aggregate: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
      loyaltyRewardRedemption: {
        create: jest.fn(),
        findFirst: jest.fn().mockResolvedValue(null),
        count: jest.fn(),
      },
      loyaltyTransaction: {
        create: jest.fn(),
        findFirst: jest.fn(),
      },
      $transaction: jest.fn(),
    };
    prisma.$transaction.mockImplementation(async (cb: any) => cb(prisma));
    const tenantContextService: any = {
      getStoreId: jest.fn().mockReturnValue('store-1'),
    };
    const eventsGateway: any = { emitToStore: jest.fn() };
    const service = new LoyaltyService(prisma, tenantContextService, eventsGateway);
    return { service, prisma };
  }

  it('(a) não incrementa totalCompleted ao pontuar selos atingindo ou passando da meta', async () => {
    const { service, prisma } = makeService();
    prisma.loyaltyProgram.findUnique.mockResolvedValue({
      isActive: true,
      type: 'FREE_PRODUCT',
      stampsRequired: 10,
      validityDays: 30,
      minOrderValue: 0,
      pointsPerReal: 1,
      cashbackPercent: 5,
    });
    prisma.loyaltyTransaction.findFirst.mockResolvedValue(null);
    prisma.loyaltyCard.findUnique.mockResolvedValue({
      id: 'card-1',
      storeId: 'store-1',
      customerPhone: '67999998888',
      customerName: 'Nathália',
      currentStamps: 10,
      pointsBalance: 0,
      cashbackBalance: 0,
      totalCompleted: 0,
      status: 'COMPLETED',
      startedAt: new Date(),
      expiresAt: new Date(Date.now() + 86400000),
    });
    prisma.loyaltyCard.update.mockImplementation(async ({ data }: any) => ({
      id: 'card-1',
      ...data,
    }));
    prisma.loyaltyTransaction.create.mockResolvedValue({});

    await service.processOrderCompleted({
      id: 'ord-11',
      storeId: 'store-1',
      customerPhone: '67999998888',
      customerName: 'Nathália',
      totalOrder: 100,
    });

    const updateCall = prisma.loyaltyCard.update.mock.calls[0][0];
    expect(updateCall.data.currentStamps).toBe(11);
    expect(updateCall.data.status).toBe('COMPLETED');
    expect(updateCall.data.totalCompleted).toBeUndefined();
  });

  it('(b) listCards retorna 0 resgates quando não há LoyaltyRewardRedemption mesmo com totalCompleted antigo inflado', async () => {
    const { service, prisma } = makeService();
    prisma.loyaltyProgram.findUnique.mockResolvedValue({
      isActive: true,
      type: 'FREE_PRODUCT',
      stampsRequired: 10,
    });
    prisma.loyaltyCard.count
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(0);
    prisma.loyaltyCard.findMany.mockResolvedValue([
      {
        id: 'card-1',
        customerPhone: '67999998888',
        customerName: 'Nathália',
        currentStamps: 11,
        totalCompleted: 3,
        status: 'COMPLETED',
        redemptions: [],
        transactions: [],
      },
    ]);
    prisma.loyaltyRewardRedemption.count.mockResolvedValue(0);
    prisma.loyaltyCard.aggregate.mockResolvedValue({
      _count: { id: 1 },
      _sum: { pointsBalance: 0, cashbackBalance: 0, currentStamps: 11 },
      _max: { pointsBalance: 0, cashbackBalance: 0, currentStamps: 11 },
    });

    const res = await service.listCards({});
    expect(res.data[0].totalCompleted).toBe(0);
  });

  it('(c) resgate com 11/10 preserva 1 selo no próximo ciclo e 10/10 vai para REDEEMED/0', async () => {
    const { service } = makeService();
    const now = new Date('2026-11-29T12:00:00Z');
    const program = { stampsRequired: 10, validityDays: 30 };

    const withCarryOver = service.buildPostRedemptionCardData(
      { currentStamps: 11 },
      program,
      'FREE_PRODUCT',
      now,
    );
    expect(withCarryOver.currentStamps).toBe(1);
    expect(withCarryOver.status).toBe('ACTIVE');
    expect(withCarryOver.startedAt).toEqual(now);
    expect(withCarryOver.expiresAt).toBeInstanceOf(Date);
    expect(withCarryOver.totalCompleted).toEqual({ increment: 1 });

    const exactMeta = service.buildPostRedemptionCardData(
      { currentStamps: 10 },
      program,
      'FREE_PRODUCT',
      now,
    );
    expect(exactMeta.currentStamps).toBe(0);
    expect(exactMeta.status).toBe('REDEEMED');
    expect(exactMeta.startedAt).toBeNull();
    expect(exactMeta.expiresAt).toBeNull();
    expect(exactMeta.totalCompleted).toEqual({ increment: 1 });
  });

  it('(d) grantReward no modo REDEEM desconta 10 de 11 levando sobra 1 e cria redemption DELIVERED', async () => {
    const { service, prisma } = makeService();
    prisma.loyaltyCard.findFirst.mockResolvedValue({
      id: 'card-1',
      storeId: 'store-1',
      customerPhone: '67999998888',
      customerName: 'Nathália',
      currentStamps: 11,
      pointsBalance: 0,
      cashbackBalance: 0,
      totalCompleted: 0,
      status: 'COMPLETED',
    });
    prisma.loyaltyProgram.findUnique.mockResolvedValue({
      isActive: true,
      type: 'FREE_PRODUCT',
      stampsRequired: 10,
      validityDays: 30,
      rewardText: 'Ganhe 1 Pod',
    });
    prisma.loyaltyCard.updateMany.mockResolvedValue({ count: 1 });
    prisma.loyaltyCard.findUnique.mockResolvedValue({
      id: 'card-1',
      currentStamps: 1,
      status: 'ACTIVE',
      totalCompleted: 1,
    });
    prisma.loyaltyRewardRedemption.create.mockResolvedValue({
      id: 'red-1',
      status: 'DELIVERED',
      orderId: null,
    });
    prisma.loyaltyTransaction.create.mockResolvedValue({});

    const res = await service.grantReward('card-1', {
      mode: 'REDEEM',
      notes: 'Entregue no balcão',
    });

    expect(prisma.loyaltyCard.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'card-1',
          storeId: 'store-1',
          status: { notIn: ['REDEEMED', 'EXPIRED'] },
          currentStamps: 11,
        }),
        data: expect.objectContaining({
          currentStamps: 1,
          status: 'ACTIVE',
          totalCompleted: { increment: 1 },
        }),
      }),
    );
    expect(prisma.loyaltyRewardRedemption.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          orderId: null,
          status: 'DELIVERED',
          notes: 'Entregue no balcão',
        }),
      }),
    );
    expect(res.card.currentStamps).toBe(1);
  });

  it('(d2) grantReward no modo COURTESY não desconta selos e registra redemption + transação', async () => {
    const { service, prisma } = makeService();
    prisma.loyaltyCard.findFirst.mockResolvedValue({
      id: 'card-2',
      storeId: 'store-1',
      customerPhone: '67999990000',
      customerName: 'João',
      currentStamps: 4,
      pointsBalance: 0,
      cashbackBalance: 0,
      totalCompleted: 0,
      status: 'ACTIVE',
    });
    prisma.loyaltyProgram.findUnique.mockResolvedValue({
      isActive: true,
      type: 'FREE_PRODUCT',
      stampsRequired: 10,
      rewardText: 'Ganhe 1 Pod',
    });
    prisma.loyaltyRewardRedemption.create.mockResolvedValue({
      id: 'red-2',
      status: 'DELIVERED',
      orderId: null,
    });
    prisma.loyaltyTransaction.create.mockResolvedValue({});

    await service.grantReward('card-2', { mode: 'COURTESY', notes: 'Aniversário' });

    expect(prisma.loyaltyCard.updateMany).not.toHaveBeenCalled();
    expect(prisma.loyaltyRewardRedemption.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'DELIVERED',
          orderId: null,
          notes: 'Aniversário',
        }),
      }),
    );
    expect(prisma.loyaltyTransaction.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          type: 'COURTESY_REWARD',
          stampsCount: 0,
        }),
      }),
    );
  });

  it('(d3) grantReward no modo REDEEM rejeita quando cartão não atingiu a meta', async () => {
    const { service, prisma } = makeService();
    prisma.loyaltyCard.findFirst.mockResolvedValue({
      id: 'card-3',
      storeId: 'store-1',
      customerPhone: '67999990001',
      currentStamps: 4,
      status: 'ACTIVE',
    });
    prisma.loyaltyProgram.findUnique.mockResolvedValue({
      isActive: true,
      type: 'FREE_PRODUCT',
      stampsRequired: 10,
    });

    await expect(
      service.grantReward('card-3', { mode: 'REDEEM' }),
    ).rejects.toThrow(BadRequestException);
  });

  it('(sec) redeemReward rejeita cartão sem meta/saldo sem criar LoyaltyRewardRedemption', async () => {
    const { service, prisma } = makeService();
    prisma.loyaltyCard.findUnique.mockResolvedValue({
      id: 'card-zero',
      storeId: 'store-1',
      customerPhone: '67999998888',
      currentStamps: 0,
      pointsBalance: 0,
      cashbackBalance: 0,
      status: 'ACTIVE',
      expiresAt: null,
    });
    prisma.loyaltyProgram.findUnique.mockResolvedValue({
      isActive: true,
      type: 'FREE_PRODUCT',
      stampsRequired: 10,
      rewardText: 'Ganhe 1 Pod',
    });

    await expect(
      service.redeemReward('67999998888', { rewardType: 'FREE_PRODUCT' }),
    ).rejects.toThrow(BadRequestException);
    expect(prisma.loyaltyRewardRedemption.create).not.toHaveBeenCalled();
  });

  it('(sec) redeemReward usa trava otimista currentStamps exato (2+ ciclos) e bloqueia double-spend quando count === 0', async () => {
    const { service, prisma } = makeService();
    prisma.loyaltyCard.findUnique.mockResolvedValue({
      id: 'card-21',
      storeId: 'store-1',
      customerPhone: '67999998888',
      currentStamps: 21,
      pointsBalance: 0,
      cashbackBalance: 0,
      status: 'COMPLETED',
      expiresAt: null,
    });
    prisma.loyaltyProgram.findUnique.mockResolvedValue({
      isActive: true,
      type: 'FREE_PRODUCT',
      stampsRequired: 10,
      validityDays: 30,
      rewardText: 'Ganhe 1 Pod',
    });
    prisma.loyaltyCard.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      service.redeemReward('67999998888', { rewardType: 'FREE_PRODUCT' }),
    ).rejects.toThrow(BadRequestException);

    expect(prisma.loyaltyCard.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'card-21',
          storeId: 'store-1',
          status: { notIn: ['REDEEMED', 'EXPIRED'] },
          currentStamps: 21,
        }),
      }),
    );
    expect(prisma.loyaltyRewardRedemption.create).not.toHaveBeenCalled();
  });

  it('(sec) grantReward bloqueia double-spend em CASHBACK quando updateMany retorna count === 0', async () => {
    const { service, prisma } = makeService();
    prisma.loyaltyCard.findFirst.mockResolvedValue({
      id: 'card-cb',
      storeId: 'store-1',
      customerPhone: '67999998888',
      currentStamps: 0,
      pointsBalance: 0,
      cashbackBalance: 25,
      status: 'ACTIVE',
    });
    prisma.loyaltyProgram.findUnique.mockResolvedValue({
      isActive: true,
      type: 'CASHBACK',
      stampsRequired: 10,
      rewardText: 'Cashback',
    });
    prisma.loyaltyCard.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      service.grantReward('card-cb', { mode: 'REDEEM' }),
    ).rejects.toThrow(BadRequestException);

    expect(prisma.loyaltyCard.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'card-cb',
          storeId: 'store-1',
          status: { notIn: ['REDEEMED', 'EXPIRED'] },
          cashbackBalance: { gt: 0 },
        }),
      }),
    );
    expect(prisma.loyaltyRewardRedemption.create).not.toHaveBeenCalled();
  });
});
