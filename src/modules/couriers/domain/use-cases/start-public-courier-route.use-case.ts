import { Injectable, NotFoundException, GoneException } from '@nestjs/common';
import { PrismaService } from '../../../../../prisma/prisma.service';
import { EventsGateway } from '../../../events/events.gateway';

@Injectable()
export class StartPublicCourierRouteUseCase {
  constructor(private prisma: PrismaService, private eventsGateway: EventsGateway) {}

  async execute(token: string) {
    if (!token || typeof token !== 'string') {
      throw new NotFoundException('Rota não encontrada');
    }

    const transaction = await this.prisma.courierTransaction.findFirst({
      where: { publicToken: token },
      include: {
        orders: {
          select: {
            id: true,
            status: true,
            storeId: true,
          },
        },
      },
    });

    if (!transaction) {
      throw new NotFoundException('Rota não encontrada');
    }

    const metadata = (transaction.routeMetadata as any) || {};

    // Validar expiração (48h)
    const expiresAt = metadata.expiresAt ? new Date(metadata.expiresAt) : new Date(transaction.createdAt.getTime() + 48 * 60 * 60 * 1000);
    if (Date.now() > expiresAt.getTime()) {
      throw new GoneException('Esta rota expirou após 48 horas');
    }

    const nowIso = new Date().toISOString();
    const isAlreadyStarted = !!metadata.startedAt;
    const startedAt = metadata.startedAt || nowIso;

    // Atualiza apenas pedidos PENDING ou CONFIRMED para DISPATCHED
    const eligibleOrderIds = transaction.orders
      .filter((o) => (o.status === 'PENDING' || o.status === 'CONFIRMED') && (!transaction.storeId || o.storeId === transaction.storeId))
      .map((o) => o.id);

    if (eligibleOrderIds.length > 0) {
      await this.prisma.order.updateMany({
        where: {
          id: { in: eligibleOrderIds },
        },
        data: {
          status: 'DISPATCHED',
        },
      });
    }

    if (!isAlreadyStarted) {
      const updatedMetadata = {
        ...metadata,
        startedAt,
      };

      await this.prisma.courierTransaction.update({
        where: { id: transaction.id },
        data: {
          routeMetadata: updatedMetadata,
        },
      });
    }

    // Notificar admin e mapa via WebSocket
    this.eventsGateway.notifyOrderUpdated({
      id: 'route_started',
      storeId: transaction.storeId ?? undefined,
    });

    return {
      success: true,
      startedAt,
      dispatchedOrdersCount: eligibleOrderIds.length,
      alreadyStarted: isAlreadyStarted,
    };
  }
}
