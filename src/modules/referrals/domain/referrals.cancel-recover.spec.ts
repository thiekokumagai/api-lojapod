/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return -- banco em memória com linhas soltas (Record<string, any>) */
import { ReferralsService, TRUSTED_REVERT_MARK } from './referrals.service';

type Row = Record<string, any>;

const MONTH = new Date();
const REWARD = 10;

/** Compara um valor com o filtro do Prisma usado pelo serviço (igual, not, in, gte, lt). */
function matches(row: Row, where: Row = {}): boolean {
  return Object.entries(where).every(([k, cond]) => {
    const v = row[k];
    if (cond && typeof cond === 'object' && !(cond instanceof Date)) {
      const c = cond as Row;
      if ('not' in c && v === c.not) return false;
      if ('in' in c && !(c.in as unknown[]).includes(v)) return false;
      if ('gte' in c && !(v >= c.gte)) return false;
      if ('lt' in c && !(v < c.lt)) return false;
      return true;
    }
    return v === cond;
  });
}

function apply(target: Row, data: Row) {
  for (const [k, v] of Object.entries(data)) {
    if (v && typeof v === 'object' && 'increment' in v) {
      target[k] = Math.round((target[k] + v.increment) * 100) / 100;
    } else if (v && typeof v === 'object' && 'decrement' in v) {
      target[k] = Math.round((target[k] - v.decrement) * 100) / 100;
    } else {
      target[k] = v;
    }
  }
}

/**
 * Banco em memória: quem indicou (code-r), o amigo (code-f) que usou R$ 5 de saldo
 * no pedido order-1, e a indicação Pendente desse pedido (prêmio R$ 10).
 */
function fakeDb(maxRewardsPerMonth = 0) {
  const codes: Record<string, Row> = {
    'code-r': {
      id: 'code-r',
      customerPhone: '67999990000',
      creditBalance: 0,
      totalReferrals: 0,
      totalEarned: 0,
      totalUsed: 0,
    },
    'code-f': {
      id: 'code-f',
      customerPhone: '67988880000',
      creditBalance: 0,
      totalReferrals: 0,
      totalEarned: 0,
      totalUsed: 5,
    },
  };
  const referrals: Row[] = [
    {
      id: 'ref-1',
      storeId: 'store-1',
      orderId: 'order-1',
      referralCodeId: 'code-r',
      referredPhone: '67988880000',
      referrerRewardAmount: REWARD,
      status: 'PENDING',
      rewardedAt: null,
      createdAt: MONTH,
    },
  ];
  let seq = 0;
  const transactions: Row[] = [];
  const addTx = (data: Row) => {
    seq += 1;
    const row = {
      id: `t${String(seq).padStart(4, '0')}`,
      createdAt: seq,
      ...data,
    };
    transactions.push(row);
    return row;
  };
  addTx({
    storeId: 'store-1',
    referralCodeId: 'code-f',
    orderId: 'order-1',
    type: 'USE_CREDIT',
    amount: 5,
  });

  const tx = {
    referral: {
      findUnique: jest.fn(({ where }: { where: Row }) =>
        Promise.resolve(
          referrals.find((r) => r.orderId === where.orderId) ?? null,
        ).then((r) => (r ? { ...r } : null)),
      ),
      updateMany: jest.fn(({ where, data }: { where: Row; data: Row }) => {
        const hit = referrals.filter((r) => matches(r, where));
        hit.forEach((r) => apply(r, data));
        return Promise.resolve({ count: hit.length });
      }),
      count: jest.fn(({ where }: { where: Row }) =>
        Promise.resolve(referrals.filter((r) => matches(r, where)).length),
      ),
    },
    referralCode: {
      findUnique: jest.fn(({ where }: { where: Row }) =>
        Promise.resolve(codes[where.id] ? { ...codes[where.id] } : null),
      ),
      update: jest.fn(({ where, data }: { where: Row; data: Row }) => {
        apply(codes[where.id], data);
        return Promise.resolve({ ...codes[where.id] });
      }),
      updateMany: jest.fn(({ where, data }: { where: Row; data: Row }) => {
        const code = codes[where.id];
        if (!code || !matches(code, where))
          return Promise.resolve({ count: 0 });
        apply(code, data);
        return Promise.resolve({ count: 1 });
      }),
    },
    referralCreditTransaction: {
      create: jest.fn(({ data }: { data: Row }) =>
        Promise.resolve(addTx(data)),
      ),
      // o mais recente (orderBy createdAt desc, id desc)
      findFirst: jest.fn(({ where }: { where: Row }) =>
        Promise.resolve(
          [...transactions].reverse().find((t) => matches(t, where)) ?? null,
        ),
      ),
      findMany: jest.fn(({ where }: { where: Row }) =>
        Promise.resolve(transactions.filter((t) => matches(t, where))),
      ),
    },
    referralProgram: {
      findUnique: jest.fn(() => Promise.resolve({ maxRewardsPerMonth })),
      findFirst: jest.fn(() => Promise.resolve({ maxRewardsPerMonth })),
    },
    order: {
      findUnique: jest.fn(() =>
        Promise.resolve({ street: null, number: null }),
      ),
      findMany: jest.fn(() => Promise.resolve([])),
    },
    customer: { findFirst: jest.fn(() => Promise.resolve(null)) },
  };
  const db = {
    ...tx,
    $transaction: jest.fn((fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
  };
  const sum = (type: string, codeId: string) =>
    transactions
      .filter((t) => t.type === type && t.referralCodeId === codeId)
      .reduce((acc, t) => acc + Number(t.amount), 0);
  return { db, codes, referrals, transactions, sum };
}

function setup(maxRewardsPerMonth = 0) {
  const fake = fakeDb(maxRewardsPerMonth);
  const service = new ReferralsService(
    fake.db as never,
    { getStoreId: () => 'store-1' } as never,
  );
  const referral = () => fake.referrals[0];
  const referrer = () => fake.codes['code-r'];
  const friend = () => fake.codes['code-f'];
  const netReward = () =>
    fake.sum('EARN_REFERRAL', 'code-r') - fake.sum('REVERT_EARN', 'code-r');
  const friendNetUsed = () =>
    fake.sum('USE_CREDIT', 'code-f') - fake.sum('REVERT_USE', 'code-f');
  return {
    ...fake,
    service,
    referral,
    referrer,
    friend,
    netReward,
    friendNetUsed,
  };
}

describe('Indicação: cancelar → recuperar → pagar', () => {
  it('volta a Premiada com um prêmio líquido e o saldo do amigo é descontado de novo', async () => {
    const t = setup();
    await t.service.rewardReferralForOrder('order-1'); // pagou
    expect(t.referrer().creditBalance).toBe(10);

    await t.service.revertOrderReferral('order-1'); // cancelou
    expect(t.referral().status).toBe('CANCELLED');
    expect(t.referrer().creditBalance).toBe(0);
    expect(t.friend().creditBalance).toBe(5); // devolvido no cancelamento

    const notice =
      await t.service.reactivateReferralForRecoveredOrder('order-1');
    expect(notice).toBeNull();
    expect(t.referral().status).toBe('PENDING');
    expect(t.friend()).toMatchObject({ creditBalance: 0, totalUsed: 5 });
    expect(t.friendNetUsed()).toBe(5);

    await t.service.rewardReferralForOrder('order-1'); // pagou de novo
    expect(t.referral().status).toBe('REWARDED');
    expect(t.referrer()).toMatchObject({
      creditBalance: 10,
      totalEarned: 10,
      totalReferrals: 1,
    });
    expect(t.netReward()).toBe(10);
  });

  it('quem indicou já gastou o crédito: cancelar/recuperar/pagar N vezes não cria crédito', async () => {
    const t = setup();
    await t.service.rewardReferralForOrder('order-1');
    t.referrer().creditBalance = 0; // gastou os R$ 10

    for (let i = 0; i < 5; i++) {
      await t.service.revertOrderReferral('order-1');
      expect(t.referrer().creditBalance).toBe(0);
      await t.service.reactivateReferralForRecoveredOrder('order-1');
      await t.service.rewardReferralForOrder('order-1');
      expect(t.referral().status).toBe('REWARDED');
      expect(t.referrer().creditBalance).toBe(0);
      expect(t.netReward()).toBe(10);
      expect(t.friend().creditBalance).toBeGreaterThanOrEqual(0);
      expect(t.friendNetUsed()).toBe(5);
    }
    expect(t.referrer()).toMatchObject({ totalReferrals: 1, totalEarned: 10 });
  });

  it('recuperar sem vaga no limite do mês deixa Cancelada com o motivo', async () => {
    const t = setup(1);
    await t.service.revertOrderReferral('order-1');
    // nesse meio tempo, outra indicação do mesmo código ocupou a vaga do mês
    t.referrals.push({
      id: 'ref-2',
      storeId: 'store-1',
      orderId: 'order-2',
      referralCodeId: 'code-r',
      referredPhone: '67977770000',
      status: 'PENDING',
      createdAt: MONTH,
    });

    const notice =
      await t.service.reactivateReferralForRecoveredOrder('order-1');
    expect(notice).toMatch(/limite de indicações do mês/);
    expect(t.referral().status).toBe('CANCELLED');

    await t.service.rewardReferralForOrder('order-1');
    expect(t.referral().status).toBe('CANCELLED');
    expect(t.referrer().creditBalance).toBe(0);
    // o desconto continua no pedido: o saldo do amigo sai de novo mesmo assim
    expect(t.friendNetUsed()).toBe(5);
  });

  it('amigo fez outra 1ª compra com indicação: fica Cancelada com o motivo', async () => {
    const t = setup();
    await t.service.revertOrderReferral('order-1');
    t.referrals.push({
      id: 'ref-3',
      storeId: 'store-1',
      orderId: 'order-3',
      referralCodeId: 'code-x',
      referredPhone: '67988880000',
      status: 'REWARDED',
      createdAt: MONTH,
    });

    const notice =
      await t.service.reactivateReferralForRecoveredOrder('order-1');
    expect(notice).toMatch(/outra 1ª compra/);
    expect(t.referral().status).toBe('CANCELLED');
  });

  it('amigo gastou parte do saldo devolvido: desconta só o que tem, nunca negativo', async () => {
    const t = setup();
    await t.service.revertOrderReferral('order-1');
    t.friend().creditBalance = 2; // gastou R$ 3 dos R$ 5 devolvidos

    await t.service.reactivateReferralForRecoveredOrder('order-1');
    expect(t.friend().creditBalance).toBe(0);
    expect(t.friendNetUsed()).toBe(2);
    const redebit = t.transactions.filter(
      (x) => x.type === 'USE_CREDIT' && x.referralCodeId === 'code-f',
    );
    expect(redebit.map((x) => x.amount)).toEqual([5, 2]);

    // cancelar de novo devolve só o que foi debitado de fato
    await t.service.revertOrderReferral('order-1');
    expect(t.friend().creditBalance).toBe(2);
    expect(t.friendNetUsed()).toBe(0);
  });

  it('recuperar duas vezes não desconta o amigo duas vezes', async () => {
    const t = setup();
    await t.service.revertOrderReferral('order-1');
    await t.service.reactivateReferralForRecoveredOrder('order-1');
    await t.service.reactivateReferralForRecoveredOrder('order-1');
    expect(t.friend().creditBalance).toBe(0);
    expect(t.friendNetUsed()).toBe(5);
    expect(t.referral().status).toBe('PENDING');
  });

  it('cancelar com saldo zerado não deixa o contador de indicações negativo', async () => {
    const t = setup();
    await t.service.rewardReferralForOrder('order-1');
    t.referrer().totalReferrals = 0; // contador já inconsistente
    await t.service.revertOrderReferral('order-1');
    expect(t.referrer().totalReferrals).toBe(0);
    expect(t.referral().status).toBe('CANCELLED');
  });
  it('estorno do código antigo com prêmio cheio: não reativa e pagar não credita', async () => {
    const t = setup();
    await t.service.rewardReferralForOrder('order-1'); // ganhou 10
    t.referrer().creditBalance = 0; // gastou
    // cancelamento no código antigo: gravou 10, mas o saldo só caiu até 0
    t.referral().status = 'CANCELLED';
    t.transactions.push({
      id: 't9999',
      createdAt: 9999,
      storeId: 'store-1',
      referralCodeId: 'code-r',
      orderId: 'order-1',
      type: 'REVERT_EARN',
      amount: 10,
      description: 'Estorno de prêmio por cancelamento do Pedido #ORDER1',
    });

    const notice =
      await t.service.reactivateReferralForRecoveredOrder('order-1');
    expect(notice).toBe(
      'Indicação cancelada antes da atualização: não é reativada automaticamente.',
    );
    expect(t.referral().status).toBe('CANCELLED');

    await t.service.rewardReferralForOrder('order-1');
    expect(t.referrer().creditBalance).toBe(0);
    expect(t.sum('EARN_REFERRAL', 'code-r')).toBe(10);
  });

  it('Pendente com estorno antigo (sem marcador): pagar não credita', async () => {
    const t = setup();
    await t.service.rewardReferralForOrder('order-1');
    t.referrer().creditBalance = 0;
    t.referral().status = 'PENDING';
    t.transactions.push({
      id: 't9999',
      createdAt: 9999,
      referralCodeId: 'code-r',
      orderId: 'order-1',
      type: 'REVERT_EARN',
      amount: 10,
      description: 'Estorno de prêmio: pagamento desfeito no Pedido #ORDER1',
    });

    await t.service.rewardReferralForOrder('order-1');
    expect(t.referral().status).toBe('REWARDED');
    expect(t.referrer().creditBalance).toBe(0);
  });

  it('cancelada sem prêmio anterior reativa e premia o valor configurado', async () => {
    const t = setup();
    await t.service.revertOrderReferral('order-1'); // cancelou ainda Pendente
    expect(t.sum('REVERT_EARN', 'code-r')).toBe(0);

    const notice =
      await t.service.reactivateReferralForRecoveredOrder('order-1');
    expect(notice).toBeNull();
    expect(t.referral().status).toBe('PENDING');

    await t.service.rewardReferralForOrder('order-1');
    expect(t.referrer()).toMatchObject({ creditBalance: 10, totalEarned: 10 });
    expect(t.netReward()).toBe(10);
  });

  it('estorno do código novo leva o marcador e permite repremiar', async () => {
    const t = setup();
    await t.service.rewardReferralForOrder('order-1');
    await t.service.revertOrderReferral('order-1');
    const revert = t.transactions.find((x) => x.type === 'REVERT_EARN');
    expect(String(revert?.description).endsWith(TRUSTED_REVERT_MARK)).toBe(
      true,
    );
  });

  it('defesa extra: nunca credita mais que o prêmio menos o líquido já creditado', async () => {
    const t = setup();
    await t.service.rewardReferralForOrder('order-1'); // EARN 10
    // histórico inconsistente: um EARN a mais e um estorno novo de 10
    t.transactions.push(
      {
        id: 't9998',
        createdAt: 9998,
        referralCodeId: 'code-r',
        orderId: 'order-1',
        type: 'EARN_REFERRAL',
        amount: 10,
      },
      {
        id: 't9999',
        createdAt: 9999,
        referralCodeId: 'code-r',
        orderId: 'order-1',
        type: 'REVERT_EARN',
        amount: 10,
        description: `Estorno${TRUSTED_REVERT_MARK}`,
      },
    );
    t.referral().status = 'PENDING';
    const before = t.referrer().creditBalance;

    await t.service.rewardReferralForOrder('order-1'); // líquido já é 10
    expect(t.referrer().creditBalance).toBe(before);
  });
});
