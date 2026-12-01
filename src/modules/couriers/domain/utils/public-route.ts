import type { Prisma } from '@prisma/client';

/**
 * Regras puras da rota pública do motoboy (link `/rota/:token`).
 *
 * A rota é a taxa FEE do motoboy. Ela pode nascer sem motoboy (rota "aberta", compartilhada no grupo de
 * WhatsApp): quem abrir o link e informar nome e telefone fica com ela. Não há chave de acesso: o celular
 * guarda nome e telefone e manda em cada pedido; ver os dados dos clientes, iniciar e marcar entregas só
 * vale para quem tem o telefone e o primeiro nome do motoboy da rota.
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

/** Quem está no celular (nome e telefone salvos), mandado em cada pedido da página da rota. */
export interface CourierIdentityInput {
  name?: string | null;
  phone?: string | null;
}

/**
 * É o motoboy desta rota? Telefone igual (só dígitos, sem 55) e mesmo primeiro nome, e cadastro ativo.
 * Substitui a antiga chave por rota: o motoboy troca de celular só digitando nome e telefone de novo.
 */
export function isRouteCourier(
  courier: { name: string; phone: string; isActive?: boolean | null } | null | undefined,
  identity: CourierIdentityInput | null | undefined,
): boolean {
  if (!courier || !identity) return false;
  if (courier.isActive === false) return false;
  if (!isValidCourierPhone(identity.phone)) return false;
  return (
    normalizeCourierPhone(courier.phone) === normalizeCourierPhone(identity.phone) &&
    firstNamesMatch(courier.name, identity.name)
  );
}
