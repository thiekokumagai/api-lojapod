import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../../../../prisma/prisma.service';
import { EventsGateway } from '../../../events/events.gateway';
import {
  isRouteExpired,
  readRouteMetadata,
  toRouteMetadataJson,
  type PublicRouteMetadata,
} from '../utils/public-route';

/** Só pedido que ainda não saiu pode entrar ou sair de uma rota pelo Mapa de Entregas. */
const EDITABLE_STATUSES = ['PENDING', 'CONFIRMED'] as const;
const MAX_ORDERS = 100;

export interface EditCourierRouteInput {
  routeId: string;
  storeId?: string | null;
  addOrderIds?: string[];
  removeOrderIds?: string[];
  /** Nova sequência das paradas (ids na ordem desejada); o que faltar fica no fim, na ordem atual. */
  orderedIds?: string[];
  /** Coordenadas das paradas novas, no mesmo formato da criação da rota. */
  stopsCoordinates?: Record<string, unknown>;
}

interface RouteOrder {
  id: string;
  orderNumber: number;
  status: string;
  paymentStatus: string;
  paymentDate: Date | null;
}

const ids = (list: unknown): string[] =>
  Array.isArray(list)
    ? Array.from(
        new Set(
          list
            .filter(
              (v): v is string => typeof v === 'string' && v.trim() !== '',
            )
            .map((v) => v.trim()),
        ),
      )
    : [];

const numbers = (orders: { orderNumber: number }[]) =>
  orders
    .map((o) => o.orderNumber)
    .sort((a, b) => a - b)
    .map((n) => `#${n}`)
    .join(', ');

/**
 * Por que o pedido não pode mais sair da rota (null = pode): o motoboy já saiu com ele (DISPATCHED), entregou
 * (COMPLETED ou marcado na rota) ou ele já foi acertado com o motoboy (pago depois que a rota foi criada).
 * Pedido cancelado nunca trava: só é desvinculado da rota e continua cancelado.
 */
export function routeOrderLock(
  order: RouteOrder,
  meta: PublicRouteMetadata,
  routeCreatedAt: Date,
): string | null {
  if (order.status === 'CANCELLED') return null;
  if (order.status === 'COMPLETED' || meta.deliveries?.[order.id])
    return 'já foi entregue';
  if (order.status === 'DISPATCHED') return 'já saiu para entrega';
  const settled =
    order.paymentStatus === 'PAID' &&
    !!order.paymentDate &&
    new Date(order.paymentDate).getTime() >= new Date(routeCreatedAt).getTime();
  return settled ? 'já foi acertado com o motoboy' : null;
}

/** "#7825 já foi entregue; #7826 já saiu para entrega" */
function describeLocks(
  orders: RouteOrder[],
  meta: PublicRouteMetadata,
  routeCreatedAt: Date,
): string | null {
  const parts = orders
    .map((o) => ({ o, reason: routeOrderLock(o, meta, routeCreatedAt) }))
    .filter((x): x is { o: RouteOrder; reason: string } => !!x.reason)
    .sort((a, b) => a.o.orderNumber - b.o.orderNumber)
    .map(({ o, reason }) => `#${o.orderNumber} ${reason}`);
  return parts.length ? parts.join('; ') : null;
}

/**
 * Alterar uma rota já criada no Mapa de Entregas: incluir pedidos livres, tirar pedidos que ainda não saíram
 * e cancelar a rota inteira (os pedidos voltam livres para o mapa e a taxa do motoboy é apagada).
 * Só a loja dona da rota mexe nela; pedido enviado, entregue ou acertado não sai.
 */
@Injectable()
export class EditCourierRouteUseCase {
  constructor(
    private readonly prisma: PrismaService,
    private readonly eventsGateway: EventsGateway,
  ) {}

  private async loadRoute(routeId: string, storeId?: string | null) {
    if (!routeId || typeof routeId !== 'string')
      throw new NotFoundException('Rota não encontrada.');
    // Login sem loja não mexe em rota nenhuma (o filtro por loja abaixo seria pulado).
    if (!storeId) throw new ForbiddenException('Usuário sem loja.');
    const route = await this.prisma.courierTransaction.findFirst({
      where: { id: routeId, type: 'FEE' },
      select: {
        id: true,
        storeId: true,
        createdAt: true,
        routeMetadata: true,
        orders: {
          select: {
            id: true,
            orderNumber: true,
            status: true,
            paymentStatus: true,
            paymentDate: true,
          },
        },
      },
    });
    // Rota de outra loja é tratada como inexistente.
    if (!route || route.storeId !== storeId) {
      throw new NotFoundException('Rota não encontrada.');
    }
    return route;
  }

  async editOrders(input: EditCourierRouteInput) {
    const addIds = ids(input.addOrderIds);
    const removeIds = ids(input.removeOrderIds);
    const orderedIds = ids(input.orderedIds);
    if (addIds.length === 0 && removeIds.length === 0 && orderedIds.length === 0) {
      throw new BadRequestException(
        'Escolha pedidos para incluir ou tirar da rota, ou a nova ordem.',
      );
    }
    if (addIds.length + removeIds.length > MAX_ORDERS) {
      throw new BadRequestException(`No máximo ${MAX_ORDERS} pedidos por vez.`);
    }
    if (addIds.some((id) => removeIds.includes(id))) {
      throw new BadRequestException(
        'O mesmo pedido não pode entrar e sair da rota ao mesmo tempo.',
      );
    }

    const route = await this.loadRoute(input.routeId, input.storeId);
    const meta = readRouteMetadata(route.routeMetadata);
    const routeOrders = route.orders as RouteOrder[];
    const inRoute = new Map(routeOrders.map((o) => [o.id, o]));

    if (addIds.length > 0 && isRouteExpired(meta, route.createdAt)) {
      throw new GoneException(
        'Esta rota expirou (48 horas). Crie uma rota nova para esses pedidos.',
      );
    }

    // Tirar: só pedido desta rota e que ainda não saiu, não foi entregue nem acertado.
    const notInRoute = removeIds.filter((id) => !inRoute.has(id));
    if (notInRoute.length > 0)
      throw new BadRequestException('Um dos pedidos não está nesta rota.');
    const toRemove = removeIds.map((id) => inRoute.get(id)!);
    const locked = describeLocks(toRemove, meta, route.createdAt);
    if (locked) {
      throw new ConflictException(
        `Não dá para tirar da rota: ${locked}. ` +
          'Se voltou sem entregar, use "Voltou" no Acerto do Motoboy.',
      );
    }

    // Incluir: pedido de entrega da mesma loja, ainda não saiu e fora de qualquer rota.
    const candidates = addIds.length
      ? await this.prisma.order.findMany({
          where: {
            id: { in: addIds },
            ...(route.storeId ? { storeId: route.storeId } : {}),
          },
          select: {
            id: true,
            orderNumber: true,
            status: true,
            courierTransactionId: true,
            deliveryModality: true,
          },
        })
      : [];
    if (candidates.length !== addIds.length)
      throw new NotFoundException('Pedido não encontrado.');
    const blocked = candidates.filter(
      (o) =>
        !(EDITABLE_STATUSES as readonly string[]).includes(o.status) ||
        !!o.courierTransactionId ||
        (o.deliveryModality ?? 'DELIVERY') !== 'DELIVERY',
    );
    if (blocked.length > 0) {
      throw new ConflictException(
        `Não dá para incluir ${numbers(blocked)}: já está em outra rota, já saiu ou não é entrega.`,
      );
    }

    const remaining = routeOrders.filter(
      (o) => !removeIds.includes(o.id) && o.status !== 'CANCELLED',
    );
    if (remaining.length + addIds.length === 0) {
      throw new BadRequestException(
        'A rota ficaria sem pedidos. Use "Cancelar rota".',
      );
    }

    const savedOrder = Array.isArray(meta.orderIds) ? meta.orderIds : [];
    const orderIds = [
      ...savedOrder.filter((id) => inRoute.has(id) && !removeIds.includes(id)),
    ];
    routeOrders.forEach((o) => {
      if (!orderIds.includes(o.id) && !removeIds.includes(o.id))
        orderIds.push(o.id);
    });
    addIds.forEach((id) => orderIds.push(id));

    // Nova sequência pedida pela loja: ids pedidos primeiro (só os que seguem na rota), o resto mantém a ordem
    if (orderedIds.length > 0) {
      const wanted = orderedIds.filter((id) => orderIds.includes(id));
      const rest = orderIds.filter((id) => !wanted.includes(id));
      orderIds.splice(0, orderIds.length, ...wanted, ...rest);
    }

    const stopsCoordinates: Record<string, unknown> = {
      ...(meta.stopsCoordinates ?? {}),
    };
    removeIds.forEach((id) => delete stopsCoordinates[id]);
    const incoming = input.stopsCoordinates;
    if (incoming && typeof incoming === 'object' && !Array.isArray(incoming)) {
      addIds.forEach((id) => {
        if (incoming[id] && typeof incoming[id] === 'object')
          stopsCoordinates[id] = incoming[id];
      });
    }

    await this.prisma.$transaction(async (tx) => {
      if (removeIds.length > 0) {
        // Condicional: se o pedido saiu, mudou de rota ou foi pago ao mesmo tempo, nada é gravado.
        const res = await tx.order.updateMany({
          where: {
            id: { in: removeIds },
            courierTransactionId: route.id,
            status: { in: [...EDITABLE_STATUSES, 'CANCELLED'] },
          },
          data: { courierTransactionId: null },
        });
        if (res.count !== removeIds.length) {
          throw new ConflictException(
            'A rota mudou enquanto você editava. Atualize a tela e tente de novo.',
          );
        }
      }
      if (addIds.length > 0) {
        const res = await tx.order.updateMany({
          where: {
            id: { in: addIds },
            courierTransactionId: null,
            status: { in: [...EDITABLE_STATUSES] },
            ...(route.storeId ? { storeId: route.storeId } : {}),
          },
          data: { courierTransactionId: route.id },
        });
        if (res.count !== addIds.length) {
          throw new ConflictException(
            'Um dos pedidos mudou enquanto você editava. Atualize a tela e tente de novo.',
          );
        }
      }
      await tx.courierTransaction.update({
        where: { id: route.id },
        data: {
          routeMetadata: toRouteMetadataJson({
            ...meta,
            orderIds,
            stopsCoordinates,
          }),
        },
      });
    });

    this.eventsGateway.notifyOrderUpdated({
      id: 'route_updated',
      storeId: route.storeId ?? undefined,
    });
    return {
      id: route.id,
      orderIds,
      added: addIds.length,
      removed: removeIds.length,
    };
  }

  async cancel(params: { routeId: string; storeId?: string | null }) {
    const route = await this.loadRoute(params.routeId, params.storeId);
    const meta = readRouteMetadata(route.routeMetadata);
    const locked = describeLocks(
      route.orders as RouteOrder[],
      meta,
      route.createdAt,
    );
    if (locked) {
      throw new ConflictException(
        `Não dá para cancelar a rota: ${locked}. ` +
          'Tire os outros pedidos da rota ou use "Voltou" no Acerto do Motoboy.',
      );
    }

    const released = await this.prisma.$transaction(async (tx) => {
      // Desvincula só quem ainda não saiu (cancelado sai e continua cancelado: não volta para o mapa).
      // O filtro fica no próprio update: um "Iniciar" ao mesmo tempo deixa o pedido na rota e a rota não é apagada.
      const res = await tx.order.updateMany({
        where: {
          courierTransactionId: route.id,
          status: { in: [...EDITABLE_STATUSES, 'CANCELLED'] },
        },
        data: { courierTransactionId: null },
      });
      const left = await tx.order.count({
        where: { courierTransactionId: route.id },
      });
      if (left > 0) {
        throw new ConflictException(
          'O motoboy saiu com a rota enquanto você cancelava. Atualize a tela.',
        );
      }
      await tx.courierTransaction.delete({ where: { id: route.id } });
      return res.count;
    });

    this.eventsGateway.notifyOrderUpdated({
      id: 'route_deleted',
      storeId: route.storeId ?? undefined,
    });
    return { id: route.id, cancelled: true, releasedOrders: released };
  }
}
