import type { Prisma } from '@prisma/client';

/**
 * Regras puras da rota pública do motoboy (link `/rota/:token`).
 *
 * A rota é a taxa FEE do motoboy. Ela pode nascer sem motoboy (rota "aberta", compartilhada no grupo de
 * WhatsApp): quem abrir o link e informar nome e telefone fica com ela. Não há chave de acesso (decisão do
 * usuário): com motoboy na rota, quem tiver o link vê a rota completa, inicia e marca entregas em nome dele.
 */

export type PublicRouteStatus = 'OPEN' | 'ASSIGNED';

export interface RouteDelivery {
  deliveredAt: string;
}

export interface PublicRouteMetadata {
  orderIds?: string[];
  returnToStore?: boolean;
  expiresAt?: string | null;
  startedAt?: string | null;
  stopsCoordinates?: Record<string, unknown>;
  status?: PublicRouteStatus;
  acceptedAt?: string | null;
  deliveries?: Record<string, RouteDelivery>;
  [key: string]: unknown;
}

/** Pedidos nestas situações ainda estão "na rua": o motoboy está com rota em andamento. */
export const ACTIVE_ROUTE_ORDER_STATUSES = [
  'PENDING',
  'CONFIRMED',
  'DISPATCHED',
] as const;

export const ROUTE_TTL_MS = 48 * 60 * 60 * 1000;

/** Metadata da rota no formato que o Prisma grava no campo JSON. */
export function toRouteMetadataJson(
  meta: PublicRouteMetadata,
): Prisma.InputJsonObject {
  return meta as unknown as Prisma.InputJsonObject;
}

export function readRouteMetadata(raw: unknown): PublicRouteMetadata {
  return raw && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as PublicRouteMetadata)
    : {};
}

export function getRouteExpiresAt(
  meta: PublicRouteMetadata,
  createdAt: Date,
): Date {
  return meta.expiresAt
    ? new Date(meta.expiresAt)
    : new Date(createdAt.getTime() + ROUTE_TTL_MS);
}

export function isRouteExpired(
  meta: PublicRouteMetadata,
  createdAt: Date,
  now = Date.now(),
): boolean {
  return now > getRouteExpiresAt(meta, createdAt).getTime();
}

/**
 * Endereço da loja para a origem do Google Maps na rota do motoboy:
 * "rua, número - bairro, cidade - UF, Brasil" (sem CEP; pula partes vazias).
 */
export function formatMapsAddress(a: {
  street?: string | null;
  number?: string | null;
  neighborhood?: string | null;
  city?: string | null;
  state?: string | null;
}): string {
  const clean = (v?: string | null) => (v ?? '').replace(/\s+/g, ' ').trim();
  const street = [clean(a.street), clean(a.number)].filter(Boolean).join(', ');
  const city = [clean(a.city), clean(a.state).toUpperCase()]
    .filter(Boolean)
    .join(' - ');
  const local = [clean(a.neighborhood), city].filter(Boolean).join(', ');
  const head = [street, local].filter(Boolean).join(' - ');
  return head ? `${head}, Brasil` : '';
}

/** Sem motoboy = aberta. O status no metadata é só informativo; quem manda é o `courierId`. */
export function getRouteStatus(
  courierId: string | null | undefined,
): PublicRouteStatus {
  return courierId ? 'ASSIGNED' : 'OPEN';
}

/** Só dígitos, sem o 55 do Brasil (aceita "+55 (66) 99999-0000" e "66999990000"). */
export function normalizeCourierPhone(
  phone: string | null | undefined,
): string {
  const digits = (phone ?? '').replace(/\D/g, '');
  return digits.length > 11 && digits.startsWith('55')
    ? digits.slice(2)
    : digits;
}

export function isValidCourierPhone(phone: string | null | undefined): boolean {
  const digits = normalizeCourierPhone(phone);
  return digits.length === 10 || digits.length === 11;
}

/** Mesmo formato que o admin grava: "(66) 99999-0000". */
export function formatCourierPhone(phone: string | null | undefined): string {
  const d = normalizeCourierPhone(phone);
  if (d.length === 11)
    return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10)
    return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return d;
}

const firstNameKey = (name: string | null | undefined) =>
  (name ?? '')
    .trim()
    .split(/\s+/)[0]
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

/** Conferência leve para retomar uma rota já atribuída: o primeiro nome bate (sem acento e maiúscula). */
export function firstNamesMatch(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  const ka = firstNameKey(a);
  return !!ka && ka === firstNameKey(b);
}

export function firstName(name: string | null | undefined): string {
  return (name ?? '').trim().split(/\s+/)[0] || 'outro motoboy';
}

/**
 * A rota abre completa pelo link? Só quando já tem motoboy e o cadastro dele está ativo. Sem chave e sem
 * nome/telefone: o link basta (risco aceito pelo usuário). Rota aberta mostra só a prévia e manda para o
 * formulário de entrada.
 */
export function isRouteOpenByLink(
  courierId: string | null | undefined,
  courier: { isActive?: boolean | null } | null | undefined,
): boolean {
  return !!courierId && !!courier && courier.isActive !== false;
}
