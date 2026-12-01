import type { PrismaService } from '../../../../../prisma/prisma.service';
import {
  findActiveCashRegister,
  getLocalDateString,
} from './active-cash-register';

// 22:59 de 30/11/2026 em Mato Grosso (UTC-4) = 02:59 de 01/12/2026 em UTC
const NOW = new Date('2026-12-01T02:59:00.000Z');

type Settings = {
  cep?: string;
  deliveryOriginCep?: string | null;
  state?: string;
} | null;

type RegisterQuery = {
  where: { startDate: { lte: Date }; endDate: { gte: Date } };
};

function makePrisma(settings: Settings) {
  const registerFindFirst = jest
    .fn<Promise<{ id: string }>, [RegisterQuery]>()
    .mockResolvedValue({ id: 'nov-2026' });
  const prisma = {
    storeSettings: { findFirst: jest.fn().mockResolvedValue(settings) },
    cashRegister: { findFirst: registerFindFirst },
  } as unknown as PrismaService;
  const queriedDay = () => registerFindFirst.mock.calls[0][0].where;
  return { prisma, registerFindFirst, queriedDay };
}

describe('getLocalDateString', () => {
  it('usa a data local da loja, não a data UTC', () => {
    expect(getLocalDateString('America/Cuiaba', NOW)).toBe('2026-11-30');
    expect(getLocalDateString('UTC', NOW)).toBe('2026-12-01');
  });
});

describe('findActiveCashRegister', () => {
  const NOV_30 = new Date('2026-11-30T00:00:00.000Z');

  it('às 22:59 de 30/11 em MT busca o caixa que cobre 30/11 (novembro)', async () => {
    const { prisma, registerFindFirst } = makePrisma({
      cep: '78850-000',
      deliveryOriginCep: null,
      state: 'MT',
    });

    const result = await findActiveCashRegister(prisma, NOW);

    expect(result).toEqual({ id: 'nov-2026' });
    expect(registerFindFirst).toHaveBeenCalledWith({
      where: { startDate: { lte: NOV_30 }, endDate: { gte: NOV_30 } },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });
  });

  it('pelo CEP de MT quando a UF está vazia', async () => {
    const { prisma, queriedDay } = makePrisma({
      cep: '78700000',
      deliveryOriginCep: null,
      state: '',
    });

    await findActiveCashRegister(prisma, NOW);

    expect(queriedDay().endDate.gte).toEqual(NOV_30);
  });

  it('o último dia do caixa vale o dia todo (meio-dia de 30/11)', async () => {
    const { prisma, queriedDay } = makePrisma({ cep: '', state: 'MT' });

    await findActiveCashRegister(prisma, new Date('2026-11-30T16:00:00.000Z'));

    expect(queriedDay().endDate.gte).toEqual(NOV_30);
  });

  it('sem configuração usa America/Sao_Paulo (00:30 de 01/12 em Brasília já é dezembro)', async () => {
    const { prisma, queriedDay } = makePrisma(null);

    await findActiveCashRegister(prisma, new Date('2026-12-01T03:30:00.000Z'));

    expect(queriedDay().startDate.lte).toEqual(
      new Date('2026-12-01T00:00:00.000Z'),
    );
  });
});
