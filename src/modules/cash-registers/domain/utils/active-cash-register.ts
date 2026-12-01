import type { PrismaService } from '../../../../../prisma/prisma.service';
import { getTimezoneFromCepOrState } from '../../../../common/utils/date.utils';

/** Data (AAAA-MM-DD) de `now` no fuso informado. */
export function getLocalDateString(
  timeZone: string,
  now: Date = new Date(),
): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** Fuso da loja atual pelo CEP/UF das configurações (padrão America/Sao_Paulo). */
export async function getStoreTimeZone(prisma: PrismaService): Promise<string> {
  const settings = await prisma.storeSettings.findFirst({
    select: { cep: true, deliveryOriginCep: true, state: true },
  });
  return getTimezoneFromCepOrState(
    settings?.deliveryOriginCep || settings?.cep,
    settings?.state,
  );
}

/**
 * Caixa que cobre o dia de hoje no fuso da loja. `startDate`/`endDate` são colunas DATE
 * (meia-noite UTC), então a comparação é feita pela data local, não pelo instante atual.
 */
export async function findActiveCashRegister(
  prisma: PrismaService,
  now: Date = new Date(),
): Promise<{ id: string } | null> {
  const today = getLocalDateString(await getStoreTimeZone(prisma), now);
  const day = new Date(`${today}T00:00:00.000Z`);
  return prisma.cashRegister.findFirst({
    where: { startDate: { lte: day }, endDate: { gte: day } },
    orderBy: { createdAt: 'desc' },
    select: { id: true },
  });
}
