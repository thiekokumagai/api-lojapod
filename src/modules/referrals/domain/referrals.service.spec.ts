/* eslint-disable @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument, @typescript-eslint/require-await */
import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ReferralsService } from './referrals.service';
import {
  buildExactPhoneVariants,
  computeReferredDiscount,
  normalizeAddressKey,
} from './referral-rules';

describe('referral-rules', () => {
  it('buildExactPhoneVariants rejects < 10 digits and builds exact 10/11 + 55 variants', () => {
    expect(buildExactPhoneVariants('99999-9999')).toEqual([]);
    expect(buildExactPhoneVariants('(11) 98888-7777')).toEqual(
      expect.arrayContaining([
        '11988887777',
        '5511988887777',
        '1188887777',
        '551188887777',
        '(11) 98888-7777',
        '(11) 8888-7777',
      ]),
    );
    expect(buildExactPhoneVariants('67999999999')).toEqual(
      expect.arrayContaining([
        '(67) 99999-9999',
        '(67) 9999-9999',
        '+5567999999999',
      ]),
    );
  });

  it('normalizeAddressKey normalizes accents, punctuation and whitespace', () => {
    expect(normalizeAddressKey('Rua São João, ', ' 123-A ')).toBe(
      'rua sao joao|123 a',
    );
    expect(normalizeAddressKey('', '123')).toBeNull();
    expect(normalizeAddressKey('Rua A', '')).toBeNull();
  });

  it('computeReferredDiscount supports FIXED and PERCENT clamped to itemsTotal', () => {
    expect(
      computeReferredDiscount({
        itemsTotal: 100,
        discountType: 'FIXED',
        discountValue: 25,
      }),
    ).toBe(25);
    expect(
      computeReferredDiscount({
        itemsTotal: 15,
        discountType: 'FIXED',
        discountValue: 25,
      }),
    ).toBe(15);
    expect(
      computeReferredDiscount({
        itemsTotal: 100,
        discountType: 'PERCENT',
        discountValue: 15,
      }),
    ).toBe(15);
    expect(
      computeReferredDiscount({
        itemsTotal: 80,
        discountType: 'PERCENT',
        discountValue: 150,
      }),
    ).toBe(80);
  });
});

describe('ReferralsService', () => {
  const storeId = 'store-1';

  const makePrismaMock = () => {
    const prisma: any = {
      referralProgram: {
        findUnique: jest.fn(),
        upsert: jest.fn(),
      },
      referralCode: {
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        findMany: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
      referral: {
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
        create: jest.fn(),
        updateMany: jest.fn(),
      },
      referralCreditTransaction: {
        findFirst: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn(),
        update: jest.fn(),
        deleteMany: jest.fn(),
      },
      order: {
        findFirst: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn(),
        count: jest.fn(),
      },
      customer: {
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
      },
      $transaction: jest.fn(),
    };
    prisma.$transaction.mockImplementation(async (cb: any) => cb(prisma));
    return prisma;
  };

  const makeService = (prisma: any) =>
    new ReferralsService(prisma, {
      getStoreId: () => storeId,
      requireStoreId: () => storeId,
    } as any);

  describe('getOrCreateMyLink', () => {
    it('rejects phones with fewer than 10 digits', async () => {
      const prisma = makePrismaMock();
      const service = makeService(prisma);
      await expect(service.getOrCreateMyLink('99999999')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('returns eligible: false when customer has no non-cancelled orders', async () => {
      const prisma = makePrismaMock();
      prisma.referralProgram.findUnique.mockResolvedValue({
        storeId,
        isActive: true,
        referredDiscountType: 'FIXED',
        referredDiscountValue: 10,
        referrerRewardValue: 15,
        minOrderValue: 50,
        maxRewardsPerMonth: 5,
      });
      prisma.referralCode.findUnique.mockResolvedValue(null);
      prisma.referralCode.findFirst.mockResolvedValue(null);
      prisma.order.count.mockResolvedValue(0);

      const service = makeService(prisma);
      const result = await service.getOrCreateMyLink('(11) 98888-7777');
      expect(result.eligible).toBe(false);
      expect((result as any).code).toBeUndefined();
      expect((result as any).customerName).toBeUndefined();
      expect((result as any).customerPhone).toBeUndefined();
    });

    it('returns code and balance with zero PII for eligible customer', async () => {
      const prisma = makePrismaMock();
      prisma.referralProgram.findUnique.mockResolvedValue({
        storeId,
        isActive: true,
        referredDiscountType: 'PERCENT',
        referredDiscountValue: 10,
        referrerRewardValue: 20,
        minOrderValue: 40,
        maxRewardsPerMonth: 10,
      });
      prisma.referralCode.findUnique.mockResolvedValue({
        id: 'code-1',
        storeId,
        code: 'POD123',
        customerPhone: '11988887777',
        customerName: 'Fulano Secreto',
        creditBalance: 35,
        totalReferrals: 2,
        totalEarned: 40,
      });

      const service = makeService(prisma);
      const result = await service.getOrCreateMyLink('11988887777');
      expect(result.eligible).toBe(true);
      expect(result.code).toBe('POD123');
      expect(result.creditBalance).toBe(35);
      expect(result.totalReferrals).toBe(2);
      expect(result.totalEarned).toBe(40);
      expect(JSON.stringify(result)).not.toContain('Fulano');
      expect(JSON.stringify(result)).not.toContain('11988887777');
    });
  });

  describe('validateFirstOrderReferral (antifraud)', () => {
    const activeProgram = {
      storeId,
      isActive: true,
      referredDiscountType: 'FIXED',
      referredDiscountValue: 15,
      referrerRewardValue: 20,
      minOrderValue: 50,
      maxRewardsPerMonth: 2,
    };

    const refCode = {
      id: 'rc-1',
      storeId,
      code: 'AMIGO1',
      customerPhone: '11911112222',
      customerName: 'João',
      creditBalance: 0,
    };

    it('blocks self-referral by phone', async () => {
      const prisma = makePrismaMock();
      prisma.referralProgram.findUnique.mockResolvedValue(activeProgram);
      prisma.referralCode.findUnique.mockResolvedValue(refCode);

      const service = makeService(prisma);
      await expect(
        service.validateFirstOrderReferral({
          storeId,
          code: 'AMIGO1',
          customerPhone: '(11) 91111-2222',
          street: 'Rua Nova',
          number: '99',
          itemsTotal: 100,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('blocks self-referral by matching normalized street + number', async () => {
      const prisma = makePrismaMock();
      prisma.referralProgram.findUnique.mockResolvedValue(activeProgram);
      prisma.referralCode.findUnique.mockResolvedValue(refCode);
      prisma.order.findMany.mockResolvedValue([
        { street: 'Rua São Paulo', number: '100' },
      ]);

      const service = makeService(prisma);
      await expect(
        service.validateFirstOrderReferral({
          storeId,
          code: 'AMIGO1',
          customerPhone: '11999998888',
          street: 'Rua Sao Paulo',
          number: '100',
          itemsTotal: 100,
        }),
      ).rejects.toThrow('mesmo endereço');
      expect(prisma.order.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ deliveryModality: 'DELIVERY' }),
        }),
      );
    });

    it('retirada na loja não compara endereço (o pedido guarda o endereço da loja)', async () => {
      const prisma = makePrismaMock();
      prisma.referralProgram.findUnique.mockResolvedValue(activeProgram);
      prisma.referralCode.findUnique.mockResolvedValue(refCode);
      // Mesmo que o indicador tenha o endereço da loja salvo, a retirada não é bloqueada
      prisma.order.findMany.mockResolvedValue([
        { street: 'Rua Arrison Correa', number: '11' },
      ]);

      const service = makeService(prisma);
      const valid = await service.validateFirstOrderReferral({
        storeId,
        code: 'AMIGO1',
        customerPhone: '11999998888',
        street: 'Rua Arrison Correa',
        number: '11',
        deliveryModality: 'STORE_PICKUP',
        itemsTotal: 100,
      });
      expect(valid.discountAmount).toBe(15);
      expect(prisma.order.findMany).not.toHaveBeenCalled();
    });

    it('retirada na loja continua bloqueando o mesmo telefone', async () => {
      const prisma = makePrismaMock();
      prisma.referralProgram.findUnique.mockResolvedValue(activeProgram);
      prisma.referralCode.findUnique.mockResolvedValue(refCode);

      const service = makeService(prisma);
      await expect(
        service.validateFirstOrderReferral({
          storeId,
          code: 'AMIGO1',
          customerPhone: '(11) 91111-2222',
          deliveryModality: 'STORE_PICKUP',
          itemsTotal: 100,
        }),
      ).rejects.toThrow('mesmo telefone');
    });

    it('blocks 2nd purchase (existing non-cancelled order)', async () => {
      const prisma = makePrismaMock();
      prisma.referralProgram.findUnique.mockResolvedValue(activeProgram);
      prisma.referralCode.findUnique.mockResolvedValue(refCode);
      prisma.order.findMany.mockResolvedValue([]);
      prisma.order.count.mockResolvedValue(1);

      const service = makeService(prisma);
      await expect(
        service.validateFirstOrderReferral({
          storeId,
          code: 'AMIGO1',
          customerPhone: '11999998888',
          street: 'Rua B',
          number: '20',
          itemsTotal: 100,
        }),
      ).rejects.toThrow('1ª compra');
    });

    it('enforces minOrderValue and maxRewardsPerMonth', async () => {
      const prisma = makePrismaMock();
      prisma.referralProgram.findUnique.mockResolvedValue(activeProgram);
      prisma.referralCode.findUnique.mockResolvedValue(refCode);
      prisma.order.findMany.mockResolvedValue([]);
      prisma.order.count.mockResolvedValue(0);
      prisma.referral.count.mockResolvedValueOnce(0);

      const service = makeService(prisma);
      await expect(
        service.validateFirstOrderReferral({
          storeId,
          code: 'AMIGO1',
          customerPhone: '11999998888',
          itemsTotal: 30,
        }),
      ).rejects.toThrow('Pedido mínimo');

      prisma.referral.count.mockResolvedValueOnce(0).mockResolvedValueOnce(2);
      await expect(
        service.validateFirstOrderReferral({
          storeId,
          code: 'AMIGO1',
          customerPhone: '11999998888',
          itemsTotal: 100,
        }),
      ).rejects.toThrow('limite mensal');

      prisma.referral.count.mockResolvedValueOnce(0).mockResolvedValueOnce(1);
      const valid = await service.validateFirstOrderReferral({
        storeId,
        code: 'AMIGO1',
        customerPhone: '11999998888',
        itemsTotal: 100,
      });
      expect(valid.discountAmount).toBe(15);
      expect(valid.referrerRewardAmount).toBe(20);
    });
  });

  describe('reserveReferralCredit & compensateReservedCredit (atomic)', () => {
    it('throws when concurrent debit fails conditional updateMany', async () => {
      const prisma = makePrismaMock();
      prisma.referralCode.findFirst.mockResolvedValue({
        id: 'rc-1',
        creditBalance: 20,
      });
      prisma.referralCode.updateMany.mockResolvedValue({ count: 0 });

      const service = makeService(prisma);
      await expect(
        service.reserveReferralCredit({
          storeId,
          customerPhone: '11988887777',
          maxUsableAmount: 50,
          requestedAmount: 20,
        }),
      ).rejects.toThrow('já utilizado ou insuficiente');
    });

    it('reserves atomically and compensates on rollback', async () => {
      const prisma = makePrismaMock();
      prisma.referralCode.findFirst.mockResolvedValue({
        id: 'rc-1',
        creditBalance: 25,
      });
      prisma.referralCode.updateMany.mockResolvedValue({ count: 1 });
      prisma.referralCreditTransaction.create.mockResolvedValue({ id: 'tx-1' });
      prisma.referralCreditTransaction.deleteMany.mockResolvedValue({
        count: 1,
      });
      prisma.referralCode.findUnique.mockResolvedValue({
        id: 'rc-1',
        creditBalance: 5,
        totalUsed: 20,
      });
      prisma.referralCode.update.mockResolvedValue({});

      const service = makeService(prisma);
      const reserved = await service.reserveReferralCredit({
        storeId,
        customerPhone: '11988887777',
        maxUsableAmount: 20,
      });
      expect(reserved).toEqual({
        referralCodeId: 'rc-1',
        transactionId: 'tx-1',
        amountUsed: 20,
      });

      await service.compensateReservedCredit(storeId, reserved!);
      expect(prisma.referralCode.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'rc-1' },
          data: expect.objectContaining({
            creditBalance: { increment: 20 },
          }),
        }),
      );
    });
  });

  describe('rewardReferralForOrder & revertOrderReferral (idempotency)', () => {
    it('credits referrer only once even if called twice', async () => {
      const prisma = makePrismaMock();
      prisma.referral.findUnique.mockResolvedValue({
        id: 'ref-1',
        storeId,
        referralCodeId: 'rc-1',
        status: 'PENDING',
        referrerRewardAmount: 20,
      });
      prisma.referral.updateMany
        .mockResolvedValueOnce({ count: 1 })
        .mockResolvedValueOnce({ count: 0 });
      prisma.referralCode.update.mockResolvedValue({});
      prisma.referralCreditTransaction.create.mockResolvedValue({});

      const service = makeService(prisma);
      await service.rewardReferralForOrder('ord-1');
      await service.rewardReferralForOrder('ord-1');

      expect(prisma.referralCode.update).toHaveBeenCalledTimes(1);
      expect(prisma.referralCreditTransaction.create).toHaveBeenCalledTimes(1);
    });

    it('reverts REWARDED referral and refunds USE_CREDIT idempotently', async () => {
      const prisma = makePrismaMock();
      prisma.referral.findUnique.mockResolvedValue({
        id: 'ref-1',
        storeId,
        referralCodeId: 'rc-1',
        status: 'REWARDED',
        referrerRewardAmount: 15,
      });
      prisma.referral.updateMany.mockResolvedValue({ count: 1 });
      prisma.referralCode.findUnique
        .mockResolvedValueOnce({
          id: 'rc-1',
          creditBalance: 15,
          totalEarned: 15,
          totalReferrals: 1,
        })
        .mockResolvedValueOnce({ id: 'rc-2', creditBalance: 0, totalUsed: 10 });
      prisma.referralCode.update.mockResolvedValue({});
      prisma.referralCode.updateMany.mockResolvedValue({ count: 1 });
      prisma.referralCreditTransaction.findMany.mockResolvedValue([
        {
          id: 'tx-use',
          storeId,
          referralCodeId: 'rc-2',
          type: 'USE_CREDIT',
          amount: 10,
        },
      ]);
      prisma.referralCreditTransaction.create.mockResolvedValue({});

      const service = makeService(prisma);
      await service.revertOrderReferral('ord-1');

      expect(prisma.referral.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'ref-1', status: 'REWARDED' },
          data: { status: 'CANCELLED' },
        }),
      );
      // prêmio: decremento atômico com guarda; saldo usado: devolvido uma vez
      expect(prisma.referralCode.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            creditBalance: { decrement: 15 },
          }),
        }),
      );
      expect(prisma.referralCode.update).toHaveBeenCalledTimes(1);
      expect(prisma.referralCode.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'rc-2' },
          data: expect.objectContaining({ creditBalance: { increment: 10 } }),
        }),
      );
    });
  });

  describe('listCodes (contagem e nome do cliente)', () => {
    it('returns non-cancelled referral count and resolves customerName from Order/Customer', async () => {
      const prisma = makePrismaMock();
      prisma.referralCode.findMany.mockResolvedValue([
        {
          id: 'rc-1',
          code: '4Q5VYH',
          customerPhone: '67991122210',
          creditBalance: 10,
          totalEarned: 10,
          totalUsed: 0,
          totalReferrals: 0,
          _count: { referrals: 2 },
        },
      ]);
      prisma.customer.findMany.mockResolvedValue([]);
      prisma.order.findMany.mockResolvedValue([
        { customerPhone: '(67) 99112-2210', customerName: 'Wesley Indicador' },
      ]);

      const service = makeService(prisma);
      const result = await service.listCodes();

      expect(result).toHaveLength(1);
      expect(result[0]._count.referrals).toBe(2);
      expect(result[0].totalReferrals).toBe(2);
      expect(result[0].customerName).toBe('Wesley Indicador');
      expect(result[0].creditBalance).toBe(10);
    });
  });

  describe('getOrCreateCodeForCustomer (admin)', () => {
    it('returns existing code scoped by storeId when found', async () => {
      const prisma = makePrismaMock();
      prisma.referralCode.findFirst.mockResolvedValueOnce({
        id: 'rc-existing',
        storeId,
        code: 'EX1234',
        customerPhone: '67991122210',
        customerId: 'cust-1',
      });

      const service = makeService(prisma);
      const res = await service.getOrCreateCodeForCustomer('(67) 99112-2210', 'cust-1');

      expect(res).toEqual({
        code: 'EX1234',
        customerPhone: '67991122210',
        customerId: 'cust-1',
      });
      expect(prisma.referralCode.create).not.toHaveBeenCalled();
    });

    it('creates a new code scoped by storeId even without previous orders', async () => {
      const prisma = makePrismaMock();
      prisma.referralCode.findFirst.mockResolvedValue(null);
      prisma.referralCode.findUnique.mockResolvedValue(null);
      prisma.referralCode.create.mockImplementation(async ({ data }: any) => ({
        id: 'rc-new',
        ...data,
      }));

      const service = makeService(prisma);
      const res = await service.getOrCreateCodeForCustomer('(67) 99888-7766', 'cust-9');

      expect(res.code).toMatch(/^[A-Z0-9]{6}$/);
      expect(res.customerPhone).toBe('67998887766');
      expect(res.customerId).toBe('cust-9');
      expect(prisma.referralCode.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            storeId,
            customerPhone: '67998887766',
            customerId: 'cust-9',
          }),
        }),
      );
    });

    it('returns the code created by a concurrent request instead of failing (P2002)', async () => {
      const prisma = makePrismaMock();
      const concurrent = {
        id: 'rc-concurrent',
        storeId,
        code: 'CC1234',
        customerPhone: '67998887766',
        customerId: 'cust-9',
      };
      // 1ª busca: não existe; após o conflito, a busca encontra o criado pela outra requisição
      prisma.referralCode.findUnique.mockResolvedValue(null);
      prisma.referralCode.findFirst
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(null)
        .mockResolvedValue(concurrent);
      prisma.referralCode.create.mockRejectedValueOnce(
        new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
          code: 'P2002',
          clientVersion: 'test',
        }),
      );

      const service = makeService(prisma);
      const res = await service.getOrCreateCodeForCustomer('(67) 99888-7766', 'cust-9');

      expect(res).toEqual({
        code: 'CC1234',
        customerPhone: '67998887766',
        customerId: 'cust-9',
      });
      expect(prisma.referralCode.create).toHaveBeenCalledTimes(1);
    });
  });
});
