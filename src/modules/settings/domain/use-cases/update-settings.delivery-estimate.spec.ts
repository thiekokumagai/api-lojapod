import { UpdateSettingsUseCase } from './update-settings.use-case';
import { toPublicStoreSettings } from '../utils/public-store-settings';

/**
 * Prazo de entrega configurável (admin → Frete): fica em deliveryRanges.estimate, campo JSON já
 * existente. A API não interpreta o valor; só precisa salvar e devolver ao site como recebeu.
 */
function build(initial: Record<string, unknown>) {
  let stored: Record<string, unknown> = { ...initial };
  const repo = {
    get: jest.fn(() => Promise.resolve({ ...stored })),
    save: jest.fn((data: Record<string, unknown>) => {
      stored = { ...stored, ...data };
      return Promise.resolve({ ...stored });
    }),
  };
  return { useCase: new UpdateSettingsUseCase(repo as never), current: () => stored };
}

describe('UpdateSettingsUseCase — prazo de entrega em deliveryRanges.estimate', () => {
  const deliveryRanges = {
    ranges: [{ id: 'a', distancia: 5, valor: 8 }],
    allowAboveMax: false,
    maxDeliveryKm: 12,
    estimate: { mode: 'FIXED', min: null, max: 60 },
  };

  it('salva o prazo junto das faixas e do raio, sem alterar nada', async () => {
    const { useCase, current } = build({ storeName: 'Loja', deliveryRanges: { ranges: [] } });
    await useCase.execute({ deliveryRanges });
    expect(current().deliveryRanges).toEqual(deliveryRanges);
  });

  it('salvar outra configuração mantém o prazo', async () => {
    const { useCase, current } = build({ storeName: 'Loja', deliveryRanges });
    await useCase.execute({ storeName: 'Loja Nova' });
    expect(current().deliveryRanges).toEqual(deliveryRanges);
  });

  it('o site público recebe o prazo', () => {
    const publicSettings = toPublicStoreSettings({ storeName: 'Loja', deliveryRanges } as never) as Record<string, unknown>;
    expect(publicSettings.deliveryRanges).toEqual(deliveryRanges);
  });
});
