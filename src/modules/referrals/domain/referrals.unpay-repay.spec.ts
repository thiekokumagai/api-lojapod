import { ReferralsService } from './referrals.service';

type Row = Record<string, unknown>;

/** Banco em memória só com o que o ciclo de prêmio da indicação usa. */
function fakeDb() {
  const referral: Row = {
    id: 'ref-1',
    storeId: 'store-1',
    orderId: 'order-1',
    referralCodeId: 'code-1',
    referrerRewardAmount: 10,
    status: 'PENDING',
    rewardedAt: null,
  };
  const code: Row = {
    id: 'code-1',
    creditBalance: 0,
    totalReferrals: 0,
    totalEarned: 0,
    totalUsed: 5,
  };
  const transactions: Row[] = [
    // o amigo usou R$ 5 de saldo neste pedido
    {
      orderId: 'order-1',
      type: 'USE_CREDIT',
      amount: 5,
      referralCodeId: 'code-2',
      storeId: 'store-1',
    },
  ];
  const apply = (target: Row, data: Row) => {
    for (const [k, v] of Object.entries(data)) {
      const op = v as { increment?: number; decrement?: number };
      target[k] =
        v && typeof v === 'object'
          ? Number(target[k]) + Number(op.increment ?? -Number(op.decrement))
          : v;
    }
  };
  const tx = {
    referral: {
      findUnique: jest.fn(({ where }: { where: Row }) =>
        Promise.resolve(
          where.orderId === referral.orderId ? { ...referral } : null,
        ),
      ),
      updateMany: jest.fn(({ where, data }: { where: Row; data: Row }) => {
        if (where.id !== referral.id || where.status !== referral.status) {
          return Promise.resolve({ count: 0 });
        }
        apply(referral, data);
        return Promise.resolve({ count: 1 });
      }),
    },
    referralCode: {
      findUnique: jest.fn(({ where }: { where: Row }) =>
        Promise.resolve(where.id === code.id ? { ...code } : null),
      ),
      update: jest.fn(({ data }: { data: Row }) => {
        apply(code, data);
        return Promise.resolve({ ...code });
      }),
      updateMany: jest.fn(({ where, data }: { where: Row; data: Row }) => {
        const min = (where.creditBalance as { gte: number }).gte;
        if (where.id !== code.id || Number(code.creditBalance) < min) {
          return Promise.resolve({ count: 0 });
        }
        apply(code, data);
        return Promise.resolve({ count: 1 });
      }),
    },
    referralCreditTransaction: {
      create: jest.fn(({ data }: { data: Row }) => {
        transactions.push(data);
        return Promise.resolve(data);
      }),
      // em ordem de gravação (orderBy createdAt asc); type aceita { in: [...] }
      findMany: jest.fn(({ where }: { where: Row }) =>
        Promise.resolve(
          transactions.filter((t) =>
            Object.entries(where).every(([k, v]) =>
              v && typeof v === 'object' && 'in' in v
                ? (v as { in: unknown[] }).in.includes(t[k])
                : t[k] === v,
            ),
          ),
        ),
      ),
      // devolve o mais recente (orderBy createdAt desc)
      findFirst: jest.fn(({ where }: { where: Row }) =>
        Promise.resolve(
          [...transactions]
            .reverse()
            .find((t) => Object.entries(where).every(([k, v]) => t[k] === v)) ??
            null,
        ),
      ),
    },
  };
  const db = {
    ...tx,
    $transaction: jest.fn((fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
  };
  const ofType = (type: string) =>
    transactions.filter((t) => t.type === type).length;
  const sumOf = (type: string) =>
    transactions
      .filter((t) => t.type === type && t.orderId === 'order-1')
      .reduce((acc, t) => acc + Number(t.amount), 0);
  return { db, referral, code, ofType, sumOf };
}

describe('Indicação: pagar → desfazer o pagamento → pagar de novo', () => {
  const setup = () => {
    const fake = fakeDb();
    const service = new ReferralsService(
      fake.db as never,
      { getStoreId: () => 'store-1' } as never,
    );
    return { ...fake, service };
  };

  it('desfazer o pagamento deixa a indicação Pendente e pagar de novo premia de novo (fluxo do usuário)', async () => {
    const { service, referral, code } = setup();

    await service.rewardReferralForOrder('order-1'); // pagou
    expect(referral.status).toBe('REWARDED');
    expect(code.creditBalance).toBe(10);

    await service.reopenReferralForUnpaidOrder('order-1'); // desfez o pagamento
    expect(referral.status).toBe('PENDING');
    expect(referral.rewardedAt).toBeNull();
    expect(code).toMatchObject({
      creditBalance: 0,
      totalReferrals: 0,
      totalEarned: 0,
    });

    await service.rewardReferralForOrder('order-1'); // pagou de novo
    expect(referral.status).toBe('REWARDED');
    expect(code).toMatchObject({
      creditBalance: 10,
      totalReferrals: 1,
      totalEarned: 10,
    });
  });

  it('pagar ou desfazer duas vezes não duplica prêmio nem estorno', async () => {
    const { service, code, ofType } = setup();
    await service.rewardReferralForOrder('order-1');
    await service.rewardReferralForOrder('order-1');
    expect(code.creditBalance).toBe(10);
    expect(ofType('EARN_REFERRAL')).toBe(1);

    await service.reopenReferralForUnpaidOrder('order-1');
    await service.reopenReferralForUnpaidOrder('order-1');
    expect(code.creditBalance).toBe(0);
    expect(ofType('REVERT_EARN')).toBe(1);

    await service.rewardReferralForOrder('order-1');
    await service.rewardReferralForOrder('order-1');
    expect(code).toMatchObject({ creditBalance: 10, totalReferrals: 1 });
    expect(ofType('EARN_REFERRAL')).toBe(2);
  });

  it('desfazer o pagamento não devolve o saldo que o amigo usou (o desconto continua no pedido)', async () => {
    const { service, ofType } = setup();
    await service.rewardReferralForOrder('order-1');
    await service.reopenReferralForUnpaidOrder('order-1');
    expect(ofType('REVERT_USE')).toBe(0);
  });

  it('cancelar o pedido continua cancelando, e cancelada não volta ao pagar', async () => {
    const { service, referral, code } = setup();
    await service.rewardReferralForOrder('order-1');
    await service.revertOrderReferral('order-1');
    expect(referral.status).toBe('CANCELLED');
    expect(code.creditBalance).toBe(0);

    await service.reopenReferralForUnpaidOrder('order-1');
    await service.rewardReferralForOrder('order-1');
    expect(referral.status).toBe('CANCELLED');
    expect(code.creditBalance).toBe(0);
  });
  it('indicador gastou o crédito: desfazer → pagar repetido N vezes nunca passa de um prêmio', async () => {
    const { service, code, sumOf } = setup();
    await service.rewardReferralForOrder('order-1');
    code.creditBalance = 0; // gastou os R$ 10 em outra compra

    for (let i = 0; i < 5; i++) {
      await service.reopenReferralForUnpaidOrder('order-1');
      expect(code.creditBalance).toBe(0);
      await service.rewardReferralForOrder('order-1');
      expect(code.creditBalance).toBe(0);
      expect(sumOf('EARN_REFERRAL') - sumOf('REVERT_EARN')).toBe(10);
    }
    expect(code).toMatchObject({ totalReferrals: 1, totalEarned: 10 });
    expect(sumOf('REVERT_EARN')).toBe(0);
  });

  it('gastou parte do crédito: estorna só o que sobrou e devolve só isso', async () => {
    const { service, code, sumOf } = setup();
    await service.rewardReferralForOrder('order-1');
    code.creditBalance = 4; // gastou R$ 6

    await service.reopenReferralForUnpaidOrder('order-1');
    expect(code).toMatchObject({ creditBalance: 0, totalEarned: 6 });
    expect(sumOf('REVERT_EARN')).toBe(4);

    await service.rewardReferralForOrder('order-1');
    expect(code).toMatchObject({
      creditBalance: 4,
      totalReferrals: 1,
      totalEarned: 10,
    });
    expect(sumOf('EARN_REFERRAL') - sumOf('REVERT_EARN')).toBe(10);
  });
});
