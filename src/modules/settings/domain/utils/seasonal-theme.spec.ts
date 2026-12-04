import { BadRequestException } from '@nestjs/common';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import {
  normalizeSeasonalTheme,
  resolveActiveSeasonalTheme,
  InvalidSeasonalThemeError,
} from './seasonal-theme';
import { UpdateSettingsUseCase } from '../use-cases/update-settings.use-case';
import { UpdateSettingsDto } from '../../infrastructure/dtos/update-settings.dto';
import { StoreSettingsController } from '../../infrastructure/controllers/store-settings.controller';

const christmas = (over: Record<string, unknown> = {}) => ({
  themeId: 'christmas',
  enabled: true,
  startsAt: '2026-12-01T03:00:00.000Z',
  endsAt: '2026-12-26T02:59:59.999Z',
  decorations: {
    logoHat: true,
    hatCorner: 'left',
    hatSize: 'lg',
    bannerText: '  🎄 Boas festas!  ',
    openingEffect: 'giftOpen',
    snow: true,
    lights: true,
  },
  ...over,
});

describe('normalizeSeasonalTheme', () => {
  it('normaliza datas em ISO, corta espaços do texto e mantém canto e tamanho válidos', () => {
    expect(normalizeSeasonalTheme(christmas())).toEqual({
      themeId: 'christmas',
      enabled: true,
      startsAt: '2026-12-01T03:00:00.000Z',
      endsAt: '2026-12-26T02:59:59.999Z',
      decorations: {
        logoHat: true,
        hatCorner: 'left',
        hatSize: 'lg',
        bannerText: '🎄 Boas festas!',
        openingEffect: 'giftOpen',
        snow: true,
        lights: true,
      },
    });
  });

  it('preenche padrões: gorro ligado, canto direito, tamanho M, sem faixa e sem datas', () => {
    expect(
      normalizeSeasonalTheme({ themeId: 'christmas', enabled: false }),
    ).toEqual({
      themeId: 'christmas',
      enabled: false,
      startsAt: null,
      endsAt: null,
      decorations: {
        logoHat: true,
        hatCorner: 'right',
        hatSize: 'md',
        bannerText: null,
        openingEffect: 'none',
        snow: false,
        lights: false,
      },
    });
  });

  it('null apaga o tema', () => {
    expect(normalizeSeasonalTheme(null)).toBeNull();
  });

  it('recusa tema fora do catálogo, data inválida e fim antes do início', () => {
    expect(() =>
      normalizeSeasonalTheme(christmas({ themeId: 'halloween' })),
    ).toThrow(InvalidSeasonalThemeError);
    expect(() =>
      normalizeSeasonalTheme(christmas({ startsAt: 'amanhã' })),
    ).toThrow(InvalidSeasonalThemeError);
    expect(() =>
      normalizeSeasonalTheme(
        christmas({
          startsAt: '2026-12-26T00:00:00Z',
          endsAt: '2026-12-01T00:00:00Z',
        }),
      ),
    ).toThrow(/anterior/);
  });
});

describe('resolveActiveSeasonalTheme (o que a vitrine recebe)', () => {
  const at = (iso: string) => new Date(iso);

  it('ligado e dentro das datas: devolve só tema, fim e enfeites', () => {
    expect(
      resolveActiveSeasonalTheme(christmas(), at('2026-12-10T12:00:00Z')),
    ).toEqual({
      themeId: 'christmas',
      endsAt: '2026-12-26T02:59:59.999Z',
      decorations: {
        logoHat: true,
        hatCorner: 'left',
        hatSize: 'lg',
        bannerText: '🎄 Boas festas!',
        openingEffect: 'giftOpen',
        snow: true,
        lights: true,
      },
    });
  });

  it('desligado, antes do início ou depois do fim: nada', () => {
    expect(
      resolveActiveSeasonalTheme(
        christmas({ enabled: false }),
        at('2026-12-10T12:00:00Z'),
      ),
    ).toBeNull();
    expect(
      resolveActiveSeasonalTheme(christmas(), at('2026-11-30T12:00:00Z')),
    ).toBeNull();
    expect(
      resolveActiveSeasonalTheme(christmas(), at('2026-12-27T12:00:00Z')),
    ).toBeNull();
  });

  it('sem datas e ligado: vale sempre; sem configuração ou configuração inválida: nada', () => {
    expect(
      resolveActiveSeasonalTheme(
        christmas({ startsAt: null, endsAt: null }),
        at('2030-01-01T00:00:00Z'),
      ),
    ).not.toBeNull();
    expect(resolveActiveSeasonalTheme(null)).toBeNull();
    expect(
      resolveActiveSeasonalTheme({ themeId: 'removido', enabled: true }),
    ).toBeNull();
  });
});

describe('UpdateSettingsDto.seasonalTheme', () => {
  const errorsFor = async (seasonalTheme: unknown) =>
    validate(plainToInstance(UpdateSettingsDto, { seasonalTheme }), {
      whitelist: true,
      forbidNonWhitelisted: true,
    });

  it('aceita o Natal completo', async () => {
    expect(await errorsFor(christmas())).toHaveLength(0);
  });

  it('recusa tema fora do catálogo, data inválida, canto/tamanho inválidos e campo desconhecido', async () => {
    expect(
      await errorsFor(christmas({ themeId: 'halloween' })),
    ).not.toHaveLength(0);
    expect(await errorsFor(christmas({ endsAt: '26/12' }))).not.toHaveLength(0);
    expect(
      await errorsFor(
        christmas({ decorations: { hatCorner: 'topo', hatSize: 'xl' } }),
      ),
    ).not.toHaveLength(0);
    expect(
      await errorsFor(christmas({ decorations: { confetti: true } })),
    ).not.toHaveLength(0);
    expect(
      await errorsFor(
        christmas({ decorations: { openingEffect: 'snowBurst' } }),
      ),
    ).not.toHaveLength(0);
  });
});

describe('UpdateSettingsUseCase.seasonalTheme', () => {
  const makeSut = (
    existing: Record<string, unknown> = { storeName: 'Loja' },
  ) => {
    const repo = {
      get: jest.fn().mockResolvedValue(existing),
      save: jest.fn().mockImplementation(async (s: unknown) => s),
    };
    return { repo, uc: new UpdateSettingsUseCase(repo as any) };
  };

  it('salva normalizado', async () => {
    const { uc, repo } = makeSut();
    await uc.execute({ seasonalTheme: christmas() });
    expect(
      repo.save.mock.calls[0][0].seasonalTheme.decorations.bannerText,
    ).toBe('🎄 Boas festas!');
  });

  it('sem o campo mantém o salvo; null apaga', async () => {
    const saved = normalizeSeasonalTheme(christmas());
    const keep = makeSut({ storeName: 'Loja', seasonalTheme: saved });
    await keep.uc.execute({ storeName: 'Outra' });
    expect(keep.repo.save.mock.calls[0][0].seasonalTheme).toEqual(saved);

    const clear = makeSut({ storeName: 'Loja', seasonalTheme: saved });
    await clear.uc.execute({ seasonalTheme: null });
    expect(clear.repo.save.mock.calls[0][0].seasonalTheme).toBeNull();
  });

  it('fim antes do início vira 400 e não salva', async () => {
    const { uc, repo } = makeSut();
    await expect(
      uc.execute({
        seasonalTheme: christmas({
          startsAt: '2026-12-26T00:00:00Z',
          endsAt: '2026-12-01T00:00:00Z',
        }),
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(repo.save).not.toHaveBeenCalled();
  });
});

describe('GET /store/settings (vitrine)', () => {
  const publicSettings = async (seasonalTheme: unknown) => {
    const useCase = {
      execute: jest
        .fn()
        .mockResolvedValue({ storeName: 'Loja', seasonalTheme }),
    };
    const controller = new StoreSettingsController(
      useCase as any,
      {} as any,
      {} as any,
    );
    return (await controller.getStoreSettings()) as unknown as Record<
      string,
      unknown
    >;
  };

  it('devolve activeSeasonalTheme calculado e esconde a configuração bruta', async () => {
    const result = await publicSettings(
      christmas({ startsAt: null, endsAt: null }),
    );
    expect(result.seasonalTheme).toBeUndefined();
    expect(result.activeSeasonalTheme).toMatchObject({ themeId: 'christmas' });
  });

  it('tema desligado: activeSeasonalTheme null', async () => {
    expect(
      (await publicSettings(christmas({ enabled: false }))).activeSeasonalTheme,
    ).toBeNull();
  });
});

describe('openingEffect (efeito ao abrir a loja)', () => {
  it('aceita giftOpen; ausente ou desconhecido vira none', () => {
    expect(normalizeSeasonalTheme(christmas())!.decorations.openingEffect).toBe(
      'giftOpen',
    );
    expect(
      normalizeSeasonalTheme({ themeId: 'christmas', enabled: true })!
        .decorations.openingEffect,
    ).toBe('none');
    expect(
      normalizeSeasonalTheme(
        christmas({ decorations: { openingEffect: 'confetti' } }),
      )!.decorations.openingEffect,
    ).toBe('none');
  });

  it('a vitrine recebe o efeito no activeSeasonalTheme', () => {
    expect(
      resolveActiveSeasonalTheme(christmas({ startsAt: null, endsAt: null }))!
        .decorations.openingEffect,
    ).toBe('giftOpen');
  });
});

describe('neve e pisca-pisca', () => {
  it('ligam só com true; ausentes ou outro valor ficam desligados', () => {
    const d = normalizeSeasonalTheme({
      themeId: 'christmas',
      enabled: true,
      decorations: { snow: 'sim', lights: 1 },
    })!.decorations;
    expect(d.snow).toBe(false);
    expect(d.lights).toBe(false);
  });

  it('o DTO recusa valor que não é booleano', async () => {
    const errors = await validate(
      plainToInstance(UpdateSettingsDto, {
        seasonalTheme: christmas({ decorations: { snow: 'sim' } }),
      }),
    );
    expect(errors).not.toHaveLength(0);
  });

  it('a vitrine recebe neve e pisca-pisca', () => {
    const active = resolveActiveSeasonalTheme(
      christmas({ startsAt: null, endsAt: null }),
    )!;
    expect(active.decorations.snow).toBe(true);
    expect(active.decorations.lights).toBe(true);
  });
});

describe('Ano Novo', () => {
  it('aceita o tema newYear com o efeito de fogos', () => {
    const config = normalizeSeasonalTheme({
      themeId: 'newYear',
      enabled: true,
      decorations: { openingEffect: 'fireworks', snow: true, lights: true },
    })!;
    expect(config.themeId).toBe('newYear');
    expect(config.decorations.openingEffect).toBe('fireworks');
    // Pisca-pisca é só do Natal: no Ano Novo fica desligado mesmo se vier ligado
    expect(config.decorations.lights).toBe(false);
    expect(config.decorations.snow).toBe(true);
  });

  it('o DTO aceita newYear e fireworks', async () => {
    const errors = await validate(
      plainToInstance(UpdateSettingsDto, {
        seasonalTheme: christmas({
          themeId: 'newYear',
          decorations: { openingEffect: 'fireworks' },
        }),
      }),
    );
    expect(errors).toHaveLength(0);
  });
});
