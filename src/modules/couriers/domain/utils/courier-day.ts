import { canonicalPaymentMethod } from '../../../orders/domain/utils/payment-method-label';
import { ORDER_RETURNED_FROM_ROUTE, type OrderReturnedFromRouteLog } from '../use-cases/return-order-from-route.use-case';

const round2 = (value: number) => Math.round(value * 100) / 100;

/** Campos do pedido usados no acerto e na conferência do motoboy. */
export const COURIER_ORDER_SELECT = {
  id: true,
  orderNumber: true,
  customerName: true,
  neighborhood: true,
  paymentMethod: true,
  paymentType: true,
  status: true,
  paymentStatus: true,
  totalOrder: true,
  changeAmount: true,
  amountProvided: true,
  createdAt: true,
} as const;

export interface CourierDayOrder {
  id: string;
  orderNumber: number;
  customerName: string;
  neighborhood: string | null;
  paymentMethod: string | null;
  /** Forma canônica: cash, pix, credit, debit, meal_voucher, food_voucher... (null = desconhecida). */
  method: string | null;
  status: string;
  paymentStatus: string;
  totalOrder: number;
  changeAmount: number;
  amountProvided: number | null;
  isCash: boolean;
}

export interface CourierDay {
  courierId: string;
  courierName: string;
  routeCount: number;
  /** Soma das taxas das rotas enviadas no dia (o que a loja deve ao motoboy). */
  feeTotal: number;
  orders: CourierDayOrder[];
  /** Pedidos que voltaram sem ser entregues (já saíram da rota). */
  returnedOrders: CourierDayOrder[];
}

export interface CourierDaySummary {
  courierId: string;
  courierName: string;
  /** Pedidos da rota sem baixa (falta acertar). */
  pendingCount: number;
  pendingTotal: number;
  /** Troco que o motoboy levou para pedidos em dinheiro ainda sem acerto (inclui os que voltaram). */
  pendingChange: number;
  /** Pedidos na maquininha (cartão e, com "Pix na maquininha", Pix) ainda sem acerto: os comprovantes estão com ele. */
  pendingCard: number;
}

export function toCourierDayOrder(o: any): CourierDayOrder {
  const method = canonicalPaymentMethod(o.paymentMethod);
  return {
    id: o.id,
    orderNumber: o.orderNumber,
    customerName: o.customerName,
    neighborhood: o.neighborhood ?? null,
    paymentMethod: o.paymentMethod ?? null,
    method,
    status: o.status,
    paymentStatus: o.paymentStatus,
    totalOrder: round2(Number(o.totalOrder) || 0),
    changeAmount: round2(Number(o.changeAmount) || 0),
    amountProvided: o.amountProvided === null || o.amountProvided === undefined ? null : round2(Number(o.amountProvided)),
    isCash: method === 'cash',
  };
}

/** Rotas (lançamentos FEE) enviadas no dia, com os pedidos e o motoboy. Filtro de loja automático. */
export function findCourierRoutesOfDay(prisma: any, range: { gte: Date; lte: Date }, courierId?: string) {
  return prisma.courierTransaction.findMany({
    where: { type: 'FEE', date: range, courierId: courierId ? courierId : { not: null } },
    include: {
      courier: { select: { id: true, name: true } },
      orders: { select: COURIER_ORDER_SELECT, orderBy: { orderNumber: 'asc' } },
    },
    orderBy: { date: 'asc' },
  });
}

/**
 * Pedidos marcados como "voltou" nas rotas informadas. O registro fica em `admin_audit_logs` (sem
 * filtro automático de loja); filtrar pelos ids das rotas, que já vieram só da loja atual, garante
 * que nada de outra loja entra. Sem limite final de data: o retorno pode ser marcado após a meia-noite.
 */
export async function findReturnedOrders(
  prisma: any,
  routes: Array<{ id: string }>,
  since: Date,
): Promise<Array<{ courierTransactionId: string; order: any }>> {
  const routeIds = new Set(routes.map((r) => r.id));
  if (routeIds.size === 0) return [];

  const logs: Array<{ after: unknown }> = await prisma.adminAuditLog.findMany({
    where: { action: ORDER_RETURNED_FROM_ROUTE, createdAt: { gte: since } },
    select: { after: true },
    orderBy: { createdAt: 'asc' },
  });
  const returns = logs
    .map((l) => l.after as OrderReturnedFromRouteLog | null)
    .filter((a): a is OrderReturnedFromRouteLog => !!a?.orderId && routeIds.has(a.courierTransactionId));
  if (returns.length === 0) return [];

  const orders: any[] = await prisma.order.findMany({
    where: { id: { in: [...new Set(returns.map((r) => r.orderId))] } },
    select: COURIER_ORDER_SELECT,
  });
  const byId = new Map(orders.map((o) => [o.id, o]));
  return returns
    .filter((r) => byId.has(r.orderId))
    .map((r) => ({ courierTransactionId: r.courierTransactionId, order: byId.get(r.orderId) }));
}

/**
 * Agrupa as rotas do dia por motoboy. Pedidos cancelados ficam de fora. Um pedido que voltou e já
 * saiu de novo numa rota do mesmo motoboy aparece só na rota nova (não fica como "voltou").
 */
export function groupCourierDay(
  routes: Array<{ id?: string; amount: unknown; routeMetadata?: unknown; courier: { id: string; name: string } | null; orders: any[] }>,
  returned: Array<{ courierTransactionId: string; order: any }> = [],
): CourierDay[] {
  const byCourier = new Map<string, CourierDay>();
  const courierByRoute = new Map<string, string>();

  for (const route of routes) {
    if (!route.courier) continue;
    const current =
      byCourier.get(route.courier.id) ??
      ({ courierId: route.courier.id, courierName: route.courier.name, routeCount: 0, feeTotal: 0, orders: [], returnedOrders: [] } as CourierDay);
    byCourier.set(route.courier.id, current);
    if (route.id) courierByRoute.set(route.id, route.courier.id);
    current.routeCount += 1;
    current.feeTotal += Number(route.amount) || 0;
    for (const raw of route.orders ?? []) {
      if (raw.status === 'CANCELLED') continue;
      current.orders.push(toCourierDayOrder(raw));
    }
  }

  const seen = new Set<string>();
  for (const r of returned) {
    const courierId = courierByRoute.get(r.courierTransactionId);
    if (!courierId || !r.order || r.order.status === 'CANCELLED') continue;
    const current = byCourier.get(courierId)!;
    if (seen.has(`${courierId}:${r.order.id}`) || current.orders.some((o) => o.id === r.order.id)) continue;
    seen.add(`${courierId}:${r.order.id}`);
    current.returnedOrders.push(toCourierDayOrder(r.order));
  }

  return [...byCourier.values()]
    .map((c) => ({ ...c, feeTotal: round2(c.feeTotal) }))
    .sort((a, b) => a.courierName.localeCompare(b.courierName, 'pt-BR'));
}

/** Resumo para a Conferência do Dia: o que ainda falta acertar com cada motoboy. */
export function summarizeCourierDay(day: CourierDay, options: { pixOnTerminal?: boolean } = {}): CourierDaySummary {
  // Maquininha do motoboy: cartão e, com "Pix na maquininha", também o Pix
  const terminalMethods = new Set(['credit', 'debit', ...(options.pixOnTerminal ? ['pix', 'pix_terminal'] : [])]);
  const pending = day.orders.filter((o) => o.paymentStatus !== 'PAID');
  // Troco ainda com ele: pedidos em dinheiro sem baixa e, enquanto o acerto não termina, o troco dos
  // que voltaram (ele volta com as notas). Acertado tudo, o troco é dado como devolvido.
  const returnedUnpaid = pending.length > 0 ? day.returnedOrders.filter((o) => o.paymentStatus !== 'PAID') : [];
  const withChange = [...pending, ...returnedUnpaid].filter((o) => o.isCash);
  return {
    courierId: day.courierId,
    courierName: day.courierName,
    pendingCount: pending.length,
    pendingTotal: round2(pending.reduce((acc, o) => acc + o.totalOrder, 0)),
    pendingChange: round2(withChange.reduce((acc, o) => acc + o.changeAmount, 0)),
    pendingCard: round2(
      pending.filter((o) => !!o.method && terminalMethods.has(o.method)).reduce((acc, o) => acc + o.totalOrder, 0),
    ),
  };
}
