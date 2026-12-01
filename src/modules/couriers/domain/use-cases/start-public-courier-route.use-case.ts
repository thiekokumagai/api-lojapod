import { Injectable, NotFoundException, GoneException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../../../../../prisma/prisma.service';
import { EventsGateway } from '../../../events/events.gateway';
import { isRouteCourier, isRouteExpired, readRouteMetadata, type CourierIdentityInput } from '../utils/public-route';

@Injectable()
export class StartPublicCourierRouteUseCase {
  constructor(private prisma: PrismaService, private eventsGateway: EventsGateway) {}

  async execute(token: string, identity?: CourierIdentityInput | null) {
    if (!token || typeof token !== 'string') {
      throw new NotFoundException('Rota não encontrada');
    }

    const transaction = await this.prisma.courierTransaction.findFirst({
      where: { publicToken: token },
      include: {
        courier: {
          select: {
            id: true,
            name: true,
            phone: true,
            isActive: true,
          },
        },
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

    const metadata = readRouteMetadata(transaction.routeMetadata);

    // Validar expiração (48h)
    if (isRouteExpired(metadata, transaction.createdAt)) {
      throw new GoneException('Esta rota expirou após 48 horas');
    }

    // Só quem entrou na rota (nome + telefone) pode iniciar: o link pode estar no grupo.
    if (!transaction.courierId || !isRouteCourier(transaction.courier, identity)) {
      throw new ForbiddenException('Entre na rota com seu nome e telefone para iniciar.');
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
          routeMetadata: updatedMetadata as any,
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
