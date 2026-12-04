/**
 * "Tema sazonal" (decoração da loja em datas como o Natal). Não confundir com o `templateId`, que é o
 * layout da loja. A loja liga o tema no admin, escolhe os enfeites e, se quiser, agenda início e fim.
 *
 * Temas: Natal e Ano Novo. Enfeites: gorro/chapéu na logo, faixa do topo, efeito de abertura,
 * neve/confete e pisca-pisca.
 */

export const SEASONAL_THEME_IDS = ['christmas', 'newYear'] as const;
export type SeasonalThemeId = (typeof SEASONAL_THEME_IDS)[number];

export const HAT_CORNERS = ['left', 'right'] as const;
export type HatCorner = (typeof HAT_CORNERS)[number];

export const HAT_SIZES = ['sm', 'md', 'lg'] as const;
export type HatSize = (typeof HAT_SIZES)[number];

/** Temas que têm pisca-pisca (luzinhas são enfeite de Natal). */
export const THEMES_WITH_LIGHTS: readonly SeasonalThemeId[] = ['christmas'];

/** Efeito que aparece por cima da loja ao abrir o site (uma vez por visita). */
export const OPENING_EFFECTS = ['none', 'giftOpen', 'fireworks'] as const;
export type OpeningEffect = (typeof OPENING_EFFECTS)[number];

export const SEASONAL_BANNER_MAX_LENGTH = 120;

export interface SeasonalDecorations {
  logoHat: boolean;
  hatCorner: HatCorner;
  hatSize: HatSize;
  /** Texto da faixa do topo enquanto o tema estiver ativo. Vazio: a faixa normal da loja continua. */
  bannerText: string | null;
  /** Efeito ao abrir a loja. Padrão: nenhum. */
  openingEffect: OpeningEffect;
  /** Neve caindo leve por cima da loja (sem bloquear clique). */
  snow: boolean;
  /** Pisca-pisca (fileira de luzinhas) no topo da loja. */
  lights: boolean;
}

export interface SeasonalThemeConfig {
  themeId: SeasonalThemeId;
  enabled: boolean;
  /** Instantes ISO 8601. Sem data: vale desde já / sem fim. */
  startsAt: string | null;
  endsAt: string | null;
  decorations: SeasonalDecorations;
}

/** O que a vitrine recebe: só quando o tema está ligado e dentro das datas (calculado no servidor). */
export interface ActiveSeasonalTheme {
  themeId: SeasonalThemeId;
  endsAt: string | null;
  decorations: SeasonalDecorations;
}

export class InvalidSeasonalThemeError extends Error {}

const isObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

function toInstant(value: unknown, field: string): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) {
    throw new InvalidSeasonalThemeError(`Data inválida em ${field}.`);
  }
  return new Date(value).toISOString();
}

/**
 * Valida e normaliza o que veio do admin. `null` desliga e apaga o tema.
 * Lança InvalidSeasonalThemeError em tema fora do catálogo ou datas inválidas / fim antes do início.
 */
export function normalizeSeasonalTheme(
  raw: unknown,
): SeasonalThemeConfig | null {
  if (raw === null || raw === undefined) return null;
  if (!isObject(raw))
    throw new InvalidSeasonalThemeError('Tema sazonal inválido.');

  const themeId = raw.themeId;
  if (
    typeof themeId !== 'string' ||
    !(SEASONAL_THEME_IDS as readonly string[]).includes(themeId)
  ) {
    throw new InvalidSeasonalThemeError('Tema sazonal não encontrado.');
  }

  const startsAt = toInstant(raw.startsAt, 'início');
  const endsAt = toInstant(raw.endsAt, 'fim');
  if (startsAt && endsAt && Date.parse(endsAt) < Date.parse(startsAt)) {
    throw new InvalidSeasonalThemeError(
      'A data de fim do tema sazonal é anterior à de início.',
    );
  }

  const d = isObject(raw.decorations) ? raw.decorations : {};
  const hatCorner = (HAT_CORNERS as readonly string[]).includes(
    d.hatCorner as string,
  )
    ? (d.hatCorner as HatCorner)
    : 'right';
  const hatSize = (HAT_SIZES as readonly string[]).includes(d.hatSize as string)
    ? (d.hatSize as HatSize)
    : 'md';
  const bannerText =
    typeof d.bannerText === 'string' && d.bannerText.trim()
      ? d.bannerText.trim().slice(0, SEASONAL_BANNER_MAX_LENGTH)
      : null;
  const openingEffect = (OPENING_EFFECTS as readonly string[]).includes(
    d.openingEffect as string,
  )
    ? (d.openingEffect as OpeningEffect)
    : 'none';

  return {
    themeId: themeId as SeasonalThemeId,
    enabled: raw.enabled === true,
    startsAt,
    endsAt,
    decorations: {
      logoHat: d.logoHat !== false,
      hatCorner,
      hatSize,
      bannerText,
      openingEffect,
      snow: d.snow === true,
      lights:
        d.lights === true &&
        THEMES_WITH_LIGHTS.includes(themeId as SeasonalThemeId),
    },
  };
}

/**
 * Tema que a vitrine deve mostrar agora: ligado e dentro das datas. Configuração salva que ficou
 * inválida (tema removido do catálogo, por exemplo) simplesmente não aparece.
 */
export function resolveActiveSeasonalTheme(
  raw: unknown,
  now: Date = new Date(),
): ActiveSeasonalTheme | null {
  let config: SeasonalThemeConfig | null;
  try {
    config = normalizeSeasonalTheme(raw);
  } catch {
    return null;
  }
  if (!config || !config.enabled) return null;

  const t = now.getTime();
  if (config.startsAt && t < Date.parse(config.startsAt)) return null;
  if (config.endsAt && t > Date.parse(config.endsAt)) return null;

  return {
    themeId: config.themeId,
    endsAt: config.endsAt,
    decorations: config.decorations,
  };
}
