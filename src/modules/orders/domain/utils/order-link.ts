import { GoneException } from '@nestjs/common';

/**
 * Link do pedido do cliente (tela de acompanhamento, Pix/checkout e consulta de pagamento) vale 24 h
 * a partir da criação do pedido. Depois disso as rotas públicas respondem 410 só com o número do
 * pedido, sem dados pessoais. O admin e os webhooks de pagamento não passam por essa regra.
 */
export const ORDER_LINK_TTL_MS = 24 * 60 * 60 * 1000;

export const ORDER_LINK_EXPIRED_CODE = 'ORDER_LINK_EXPIRED';

export function isOrderLinkExpired(
  createdAt: Date | string | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!createdAt) return false;
  const created = new Date(createdAt).getTime();
  if (Number.isNaN(created)) return false;
  return now.getTime() > created + ORDER_LINK_TTL_MS;
}

/** 410 com só o número do pedido (para a tela "link expirado" oferecer falar com a loja). */
export class OrderLinkExpiredException extends GoneException {
  constructor(orderNumber: number | null | undefined) {
    super({
      statusCode: 410,
      error: 'Gone',
      code: ORDER_LINK_EXPIRED_CODE,
      message:
        'Este link do pedido expirou. Fale com a loja para saber do seu pedido.',
      orderNumber: orderNumber ?? null,
    });
  }
}

interface OrderLookup {
  order: {
    findFirst: (args: {
      where: { id: string; storeId?: string };
      select: { createdAt: true; orderNumber: true };
    }) => Promise<{ createdAt: Date; orderNumber: number | null } | null>;
  };
}

/**
 * Para as rotas públicas de pagamento: recusa pedido com o link vencido. Pedido não encontrado segue
 * para a rota, que já responde 404 do jeito dela.
 */
export async function assertOrderLinkActive(
  prisma: OrderLookup,
  orderId: string,
  storeId?: string | null,
  now: Date = new Date(),
): Promise<void> {
  const order = await prisma.order.findFirst({
    where: { id: orderId, ...(storeId ? { storeId } : {}) },
    select: { createdAt: true, orderNumber: true },
  });
  if (order && isOrderLinkExpired(order.createdAt, now)) {
    throw new OrderLinkExpiredException(order.orderNumber);
  }
}
