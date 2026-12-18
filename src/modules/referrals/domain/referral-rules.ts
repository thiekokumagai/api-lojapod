import { randomBytes } from 'crypto';

function n(v: unknown): number {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
}

export function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

/**
 * Gera variações exatas normalizadas de telefone BR (com/sem DDI 55 e 9º dígito
 * dentro do mesmo DDD). Telefones com menos de 10 dígitos retornam [].
 */
function addFormattedBrVariants(variants: Set<string>, local: string) {
  variants.add(local);
  variants.add(`55${local}`);
  variants.add(`+55${local}`);

  const ddd = local.slice(0, 2);
  const rest = local.slice(2);
  if (local.length === 11) {
    const p1 = rest.slice(0, 5);
    const p2 = rest.slice(5);
    variants.add(`(${ddd}) ${p1}-${p2}`);
    variants.add(`(${ddd})${p1}-${p2}`);
    variants.add(`(${ddd}) ${rest}`);
    variants.add(`${ddd} ${p1}-${p2}`);
    variants.add(`${ddd} ${rest}`);
    variants.add(`+55 (${ddd}) ${p1}-${p2}`);
    variants.add(`+55 ${ddd} ${p1}-${p2}`);
  } else if (local.length === 10) {
    const p1 = rest.slice(0, 4);
    const p2 = rest.slice(4);
    variants.add(`(${ddd}) ${p1}-${p2}`);
    variants.add(`(${ddd})${p1}-${p2}`);
    variants.add(`(${ddd}) ${rest}`);
    variants.add(`${ddd} ${p1}-${p2}`);
    variants.add(`${ddd} ${rest}`);
    variants.add(`+55 (${ddd}) ${p1}-${p2}`);
    variants.add(`+55 ${ddd} ${p1}-${p2}`);
  }
}

export function buildExactPhoneVariants(phone?: string | null): string[] {
  const trimmed = (phone || '').trim();
  const clean = trimmed.replace(/\D/g, '');
  if (clean.length < 10) return [];

  const local =
    clean.startsWith('55') && clean.length >= 12 ? clean.slice(2) : clean;
  if (local.length < 10 || local.length > 11) {
    return Array.from(new Set([clean, trimmed].filter(Boolean)));
  }

  const variants = new Set<string>([clean]);
  if (trimmed) variants.add(trimmed);
  addFormattedBrVariants(variants, local);

  if (local.length === 11 && local[2] === '9') {
    const without9 = `${local.slice(0, 2)}${local.slice(3)}`;
    addFormattedBrVariants(variants, without9);
  } else if (local.length === 10) {
    const with9 = `${local.slice(0, 2)}9${local.slice(2)}`;
    addFormattedBrVariants(variants, with9);
  }

  return Array.from(variants);
}

/** Pedido de entrega no endereço do cliente. Vazio conta como DELIVERY (padrão do banco). */
export function isDeliveryModality(modality?: string | null): boolean {
  return (modality || 'DELIVERY') === 'DELIVERY';
}

/**
 * Normaliza rua + número para bloqueio de autoindicação no mesmo endereço.
 * Retorna null quando não há endereço de entrega válido (ex.: retirada na loja).
 */
export function normalizeAddressKey(
  street?: string | null,
  number?: string | null,
): string | null {
  const norm = (s?: string | null) =>
    (s || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const st = norm(street);
  const num = norm(number);
  if (!st || !num || st === 'retirada' || st === 'retirada na loja') {
    return null;
  }
  return `${st}|${num}`;
}

export function computeReferredDiscount(input: {
  itemsTotal: number;
  discountType: string;
  discountValue: unknown;
  minOrderValue?: unknown;
}): number {
  const itemsTotal = Math.max(0, n(input.itemsTotal));
  const minOrderValue = Math.max(0, n(input.minOrderValue));
  if (itemsTotal <= 0 || itemsTotal < minOrderValue) return 0;

  const val = Math.max(0, n(input.discountValue));
  if (val <= 0) return 0;

  if (input.discountType === 'PERCENT') {
    const pct = Math.min(100, val);
    return round2(Math.min(itemsTotal, (itemsTotal * pct) / 100));
  }
  return round2(Math.min(itemsTotal, val));
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateShortReferralCode(length = 6): string {
  const bytes = randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return out;
}
