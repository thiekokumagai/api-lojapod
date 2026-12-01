import type { OrderRouteInfo } from '../../../couriers/domain/utils/courier-fee';
import { releaseCancelledOrderFromOpenRoute } from '../../../couriers/domain/utils/open-route-cancel';
import type { Order } from '../entities/order.entity';

interface RouteEvents {
  notifyOrderUpdated(order: unknown): void;
}

/**
 * Depois de cancelar: se o pedido estava numa rota aberta (sem motoboy), tira o pedido dela (e apaga a rota que
 * ficou vazia), limpa o vínculo no pedido devolvido e avisa o mapa. Devolve `true` quando o pedido saiu da rota.
 * Falha aqui não desfaz o cancelamento: só registra o erro.
 */
export async function releaseFromOpenRoute(
  prisma: Parameters<typeof releaseCancelledOrderFromOpenRoute>[0],
  events: RouteEvents,
  order: Order,
  routeBefore: OrderRouteInfo | null,
): Promise<boolean> {
  const tx = routeBefore?.tx;
  if (!tx || tx.type !== 'FEE' || tx.courierId) return false;

  try {
    const result = await releaseCancelledOrderFromOpenRoute(
      prisma,
      order.id,
      tx.id,
    );
    if (!result.released) return false;

    order.courierTransactionId = null;
    order.courier = undefined;
    events.notifyOrderUpdated({
      id: result.routeDeleted ? 'route_deleted' : 'route_updated',
      storeId: result.storeId ?? order.storeId,
    });
    return true;
  } catch (err) {
    console.error(
      '[CancelOrder] Erro ao tirar o pedido cancelado da rota aberta:',
      err,
    );
    return false;
  }
}
