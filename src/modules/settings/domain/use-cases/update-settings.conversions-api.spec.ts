import { UpdateSettingsUseCase } from './update-settings.use-case';

const TOKEN = 'EAAT-token-de-exemplo';

/** Repositório em memória: o que foi salvo é o que o próximo get devolve. */
function build(initial: Record<string, unknown>) {
  let stored: Record<string, unknown> = { ...initial };
  const repo = {
    get: jest.fn(() => Promise.resolve({ ...stored })),
    save: jest.fn((data: Record<string, unknown>) => {
      stored = { ...stored, ...data };
      return Promise.resolve({ ...stored });
    }),
  };
  const useCase = new UpdateSettingsUseCase(repo as never);
  return { useCase, current: () => stored };
}

describe('UpdateSettingsUseCase — API de Conversões (Meta)', () => {
  const initial = {
    storeName: 'Loja',
    facebookConversionsToken: TOKEN,
    facebookConversionsApiEnabled: false,
  };

  it('ligar e salvar persiste true e o próximo get devolve ligado', async () => {
    const { useCase, current } = build(initial);
    await useCase.execute({
      facebookConversionsApiEnabled: true,
      facebookConversionsToken: TOKEN,
    });
    expect(current()).toMatchObject({
      facebookConversionsApiEnabled: true,
      facebookConversionsToken: TOKEN,
    });
  });

  it('salvar sem enviar token nem interruptor mantém os dois', async () => {
    const { useCase, current } = build({
      ...initial,
      facebookConversionsApiEnabled: true,
    });
    await useCase.execute({ storeName: 'Loja Nova' });
    expect(current()).toMatchObject({
      facebookConversionsApiEnabled: true,
      facebookConversionsToken: TOKEN,
    });
  });

  it('desligar persiste false sem apagar o token', async () => {
    const { useCase, current } = build({
      ...initial,
      facebookConversionsApiEnabled: true,
    });
    await useCase.execute({ facebookConversionsApiEnabled: false });
    expect(current()).toMatchObject({
      facebookConversionsApiEnabled: false,
      facebookConversionsToken: TOKEN,
    });
  });
});
