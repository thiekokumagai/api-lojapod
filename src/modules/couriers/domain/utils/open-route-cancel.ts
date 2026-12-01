import { readRouteMetadata, toRouteMetadataJson } from './public-route';

/**
 * Pedido cancelado numa rota ABERTA (sem motoboy, ainda no grupo de WhatsApp) sai da rota.
 *
 * Na rota já atribuída o pedido cancelado continua nela, marcado como cancelado, porque a taxa do motoboy
 * precisa ser ajustada. Na rota aberta ninguém trabalhou ainda: o pedido sai da rota e, se ela ficar sem
 * pedido ativo, a rota (taxa) é apagada; o link compartilhado passa a responder "rota não encontrada".
 */

export interface OpenRouteRelease {
  /** O pedido saiu da rota. */
  released: boolean;
  /** A rota ficou sem pedido ativo e foi apagada. */
  routeDeleted: boolean;
  transactionId: string | null;
  storeId: string | null;
}

const NOT_RELEASED: OpenRouteRelease = {
  released: false,
  routeDeleted: false,
  transactionId: null,
  storeId: null,
};

interface RouteRow {
  id: string;
  type: string;
  courierId: string | null;
  storeId: string | null;
  routeMetadata: unknown;
}

interface TxClient {
  courierTransaction: {
    findUnique: (args: any) => Promise<RouteRow | null>;
    updateMany: (args: any) => Promise<{ count: number }>;
    deleteMany: (args: any) => Promise<{ count: number }>;
  };
  order: {
    updateMany: (args: any) => Promise<{ count: number }>;
    count: (args: any) => Promise<number>;
  };
}

interface PrismaWithTransaction {
  $transaction: <T>(fn: (tx: TxClient) => Promise<T>) => Promise<T>;
}

/**
 * Chamar DEPOIS de cancelar o pedido. Não faz nada se a rota já tem motoboy (inclusive se ele aceitou
 * no meio do caminho: a gravação é condicional a `courierId: null`).
 */
export async function releaseCancelledOrderFromOpenRoute(
  prisma: PrismaWithTransaction,
  orderId: string,
  transactionId: string | null | undefined,
): Promise<OpenRouteRelease> {
  if (!transactionId) return NOT_RELEASED;

  return prisma.$transaction(async (tx) => {
    const route = await tx.courierTransaction.findUnique({
      where: { id: transactionId },
      select: {
        id: true,
        type: true,
        courierId: true,
        storeId: true,
        routeMetadata: true,
      },
    });
    if (!route || route.type !== 'FEE' || route.courierId) return NOT_RELEASED;

    const meta = readRouteMetadata(route.routeMetadata);
    const stopsCoordinates = { ...(meta.stopsCoordinates ?? {}) };
    delete stopsCoordinates[orderId];

    // Trava a rota ainda aberta; se um motoboy aceitou agora, count = 0 e nada muda.
    const claimed = await tx.courierTransaction.updateMany({
      where: { id: route.id, courierId: null },
      data: {
        routeMetadata: toRouteMetadataJson({
          ...meta,
          orderIds: (meta.orderIds ?? []).filter((id) => id !== orderId),
          stopsCoordinates,
        }),
      },
    });
    if (claimed.count === 0) return NOT_RELEASED;

    await tx.order.updateMany({
      where: { id: orderId, courierTransactionId: route.id },
      data: { courierTransactionId: null },
    });

    const activeLeft = await tx.order.count({
      where: { courierTransactionId: route.id, status: { not: 'CANCELLED' } },
    });

    let routeDeleted = false;
    if (activeLeft === 0) {
      // Cancelados antigos ainda presos à rota também saem, para a rota vazia poder ser apagada.
      await tx.order.updateMany({
        where: { courierTransactionId: route.id },
        data: { courierTransactionId: null },
      });
      const deleted = await tx.courierTransaction.deleteMany({
        where: { id: route.id, courierId: null },
      });
      routeDeleted = deleted.count > 0;
    }

    return {
      released: true,
      routeDeleted,
      transactionId: route.id,
      storeId: route.storeId ?? null,
    };
  });
}
