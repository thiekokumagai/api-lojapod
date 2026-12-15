import { Prisma } from '@prisma/client';
import { UpdateWebPushSubscriptionUseCase } from './update-web-push-subscription.use-case';
import { PrismaUsersRepository } from '../../infrastructure/database/prisma-users.repository';

type Sub = { endpoint: string };

/** Banco em memória: o SQL de busca por endpoint vira um filtro em JS. */
function fakePrisma(rows: Record<string, { webPushSubscription: unknown }>) {
  const prisma = {
    $queryRaw: jest.fn(
      (_sql: TemplateStringsArray, userId: string, asArray: string) => {
        const endpoint = (JSON.parse(asArray) as Sub[])[0].endpoint;
        return Promise.resolve(
          Object.entries(rows)
            .filter(([id, row]) => {
              if (id === userId || !row.webPushSubscription) return false;
              const subs = Array.isArray(row.webPushSubscription)
                ? (row.webPushSubscription as Sub[])
                : [row.webPushSubscription as Sub];
              return subs.some((s) => s.endpoint === endpoint);
            })
            .map(([id]) => ({ id })),
        );
      },
    ),
    user: {
      findUnique: jest.fn(({ where }: { where: { id: string } }) =>
        Promise.resolve(
          rows[where.id] ? { id: where.id, ...rows[where.id] } : null,
        ),
      ),
      update: jest.fn(
        ({
          where,
          data,
        }: {
          where: { id: string };
          data: { webPushSubscription: unknown };
        }) => {
          rows[where.id] = { ...rows[where.id], ...data };
          return Promise.resolve({ id: where.id, ...rows[where.id] });
        },
      ),
    },
  };
  return prisma;
}

describe('UpdateWebPushSubscriptionUseCase — um app instalado avisa uma loja só', () => {
  it('app que já esteve logado na loja A e agora se inscreve na loja B sai da loja A', async () => {
    const rows: Record<string, { webPushSubscription: unknown }> = {
      // usuário da loja A: celular dele (app-a) + o app-b que ficou da vez que logou lá
      'u-a': {
        webPushSubscription: [
          { endpoint: 'https://push/app-a' },
          { endpoint: 'https://push/app-b' },
        ],
      },
      'u-b': { webPushSubscription: null },
      // formato antigo (objeto único) com o mesmo app
      'u-old': { webPushSubscription: { endpoint: 'https://push/app-b' } },
    };
    const repo = new PrismaUsersRepository(fakePrisma(rows) as never);
    const useCase = new UpdateWebPushSubscriptionUseCase(repo);

    await useCase.execute('u-b', { endpoint: 'https://push/app-b', keys: {} });

    expect(rows['u-b'].webPushSubscription).toEqual([
      { endpoint: 'https://push/app-b', keys: {} },
    ]);
    expect(rows['u-a'].webPushSubscription).toEqual([
      { endpoint: 'https://push/app-a' },
    ]);
    expect(rows['u-old'].webPushSubscription).toBe(Prisma.DbNull);
  });

  it('reinscrever o mesmo app no mesmo usuário não duplica nem mexe nos outros', async () => {
    const rows: Record<string, { webPushSubscription: unknown }> = {
      'u-a': { webPushSubscription: [{ endpoint: 'https://push/app-a' }] },
      'u-c': { webPushSubscription: [{ endpoint: 'https://push/app-c' }] },
    };
    const repo = new PrismaUsersRepository(fakePrisma(rows) as never);
    const useCase = new UpdateWebPushSubscriptionUseCase(repo);

    await useCase.execute('u-a', { endpoint: 'https://push/app-a', keys: {} });

    expect(rows['u-a'].webPushSubscription).toEqual([
      { endpoint: 'https://push/app-a', keys: {} },
    ]);
    expect(rows['u-c'].webPushSubscription).toEqual([
      { endpoint: 'https://push/app-c' },
    ]);
  });
});
