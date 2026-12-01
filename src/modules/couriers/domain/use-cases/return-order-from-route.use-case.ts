import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../../../prisma/prisma.service';
import { EventsGateway } from '../../../events/events.gateway';

/** Ação gravada em `admin_audit_logs` quando um pedido volta da rota sem ser entregue. */
export const ORDER_RETURNED_FROM_ROUTE = 'ORDER_RETURNED_FROM_ROUTE';

/** O que fica guardado em `after` do registro (lido pela Conferência do Dia). */
export interface OrderReturnedFromRouteLog {
  orderId: string;
  orderNumber: number;
  courierTransactionId: string;
  courierId: string | null;
  previousStatus: string;
}

// Só pedido que ainda está na rua (ou nem saiu) pode "voltar"; entregue ou cancelado não.
const RETURNABLE_STATUSES = ['PENDING', 'CONFIRMED', 'DISPATCHED'];

/**
 * Motoboy voltou com o pedido sem entregar (cliente ausente, recusou...).
 *
 * - Tira o pedido da rota (`courierTransactionId = null`): ele volta a aparecer livre no Mapa de
 *   Entregas e pode sair numa nova rota.
 * - "Saiu para entrega" volta para "Em preparo" (CONFIRMED). A mudança é feita direto no banco,
 *   sem o fluxo de troca de status, para não disparar o Uber automático nem mexer em fidelidade.
 * - Não mexe no pagamento: o pedido não é dado como pago nem como entregue.
 * - A taxa da rota não muda (o motoboy fez a corrida).
 * - Registra o retorno em `admin_audit_logs` para a Conferência do Dia mostrar o pedido separado.
 */
@Injectable()
export class ReturnOrderFromRouteUseCase {
  constructor(
    private readonly prisma: PrismaService,
    private readonly eventsGateway: EventsGateway,
  ) {}

  async execute(params: { orderId: string; storeId?: string | null; actorId?: string | null }) {
    const { orderId, storeId, actorId } = params;

    // findFirst passa pelo filtro de loja do Prisma; com loja no token, pedido de outra loja não aparece.
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, ...(storeId ? { storeId } : {}) },
      select: {
        id: true,
        orderNumber: true,
        status: true,
        storeId: true,
        courierTransactionId: true,
        courierTransaction: { select: { id: true, type: true, courierId: true } },
      },
    });
    if (!order) throw new NotFoundException('Pedido não encontrado.');

    const route = order.courierTransaction;
    if (!order.courierTransactionId || !route || route.type !== 'FEE') {
      throw new BadRequestException(`O pedido #${order.orderNumber} não está em nenhuma rota de motoboy.`);
    }
    if (!RETURNABLE_STATUSES.includes(order.status)) {
      throw new ConflictException(
        order.status === 'COMPLETED'
          ? `O pedido #${order.orderNumber} já está como entregue. Mude a situação dele antes de marcar que voltou.`
          : `O pedido #${order.orderNumber} está cancelado.`,
      );
    }

    const nextStatus = order.status === 'DISPATCHED' ? 'CONFIRMED' : order.status;
    const log: OrderReturnedFromRouteLog = {
      orderId: order.id,
      orderNumber: order.orderNumber,
      courierTransactionId: route.id,
      courierId: route.courierId,
      previousStatus: order.status,
    };

    const updated = await this.prisma.$transaction(async (tx) => {
      // Condicional: se outra tela já tirou o pedido da rota ou mudou a situação, não sobrescreve.
      const res = await tx.order.updateMany({
        where: { id: order.id, courierTransactionId: route.id, status: order.status as any },
        data: { courierTransactionId: null, status: nextStatus as any },
      });
      if (res.count === 0) {
        throw new ConflictException('O pedido mudou enquanto você marcava. Atualize a tela e tente de novo.');
      }
      await tx.adminAuditLog.create({
        data: {
          actorId: actorId ?? null,
          storeId: order.storeId ?? storeId ?? null,
          action: ORDER_RETURNED_FROM_ROUTE,
          before: { courierTransactionId: route.id, status: order.status },
          after: log as any,
        },
      });
      return tx.order.findFirst({ where: { id: order.id } });
    });

    this.eventsGateway.notifyOrderUpdated(updated ?? { id: order.id, storeId: order.storeId });
    return { orderId: order.id, orderNumber: order.orderNumber, status: nextStatus, courierTransactionId: null };
  }
}
