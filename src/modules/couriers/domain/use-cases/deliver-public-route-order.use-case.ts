import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../../../../prisma/prisma.service';
import { UpdateOrderStatusUseCase } from '../../../orders/domain/use-cases/update-order-status.use-case';
import { OrderStatus } from '../../../orders/domain/entities/order.entity';
import {
  isRouteCourier,
  isRouteExpired,
  readRouteMetadata,
  type CourierIdentityInput,
  type RouteDelivery,
} from '../utils/public-route';

export interface DeliverPublicRouteOrderInput {
  identity?: CourierIdentityInput | null;
  orderId: string;
}

/**
 * "Entregue" numa parada da rota, pelo motoboy no link.
 * - Confere se nome e telefone são do motoboy da rota.
 * - Marca o pedido como entregue (COMPLETED) pelo mesmo fluxo do admin.
 * - NÃO altera o pagamento (paymentStatus fica em aberto para conferência com os comprovantes no acerto).
 * - Repetir não duplica nada.
 */
@Injectable()
export class DeliverPublicRouteOrderUseCase {
  constructor(
    private readonly prisma: PrismaService,
    private readonly updateOrderStatusUseCase: UpdateOrderStatusUseCase,
  ) {}

  async execute(token: string, input: DeliverPublicRouteOrderInput) {
    if (!input?.orderId) throw new BadRequestException('Informe o pedido.');
    if (!token || typeof token !== 'string')
      throw new NotFoundException('Rota não encontrada');

    const route = await this.prisma.courierTransaction.findFirst({
      where: { publicToken: token, type: 'FEE' },
      select: {
        id: true,
        storeId: true,
        courierId: true,
        createdAt: true,
        routeMetadata: true,
        courier: {
          select: { id: true, name: true, phone: true, isActive: true },
        },
        orders: {
          select: { id: true, orderNumber: true, status: true, storeId: true },
        },
      },
    });
    if (!route) throw new NotFoundException('Rota não encontrada');

    const meta = readRouteMetadata(route.routeMetadata);
    if (isRouteExpired(meta, route.createdAt))
      throw new GoneException('Esta rota expirou após 48 horas');
    if (!route.courierId || !isRouteCourier(route.courier, input.identity)) {
      throw new ForbiddenException(
        'Entre na rota com seu nome e telefone para marcar as entregas.',
      );
    }

    const order = route.orders.find(
      (o) =>
        o.id === input.orderId &&
        (!route.storeId || o.storeId === route.storeId),
    );
    if (!order) throw new NotFoundException('Este pedido não está nesta rota.');
    if (order.status === 'CANCELLED') {
      throw new ConflictException(
        `O pedido #${order.orderNumber} foi cancelado.`,
      );
    }

    const already = meta.deliveries?.[order.id];
    if (order.status === 'COMPLETED' && already) {
      return { orderId: order.id, alreadyDelivered: true, delivery: already };
    }

    if (order.status !== 'COMPLETED') {
      await this.updateOrderStatusUseCase.execute(
        order.id,
        { status: OrderStatus.COMPLETED },
        route.storeId ? { storeId: route.storeId, role: 'COURIER' } : null,
      );
    }

    const delivery: RouteDelivery = {
      deliveredAt: new Date().toISOString(),
    };
    await this.prisma.$executeRaw`
      UPDATE "courier_transactions"
      SET "routeMetadata" = COALESCE("routeMetadata", '{}'::jsonb)
        || jsonb_build_object(
          'deliveries',
          COALESCE("routeMetadata"->'deliveries', '{}'::jsonb)
            || jsonb_build_object(${order.id}::text, ${JSON.stringify(delivery)}::jsonb)
        )
      WHERE "id" = ${route.id}`;

    return {
      orderId: order.id,
      alreadyDelivered: order.status === 'COMPLETED',
      delivery,
    };
  }
}
