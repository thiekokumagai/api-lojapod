import { Injectable, NotFoundException, GoneException } from '@nestjs/common';
import { PrismaService } from '../../../../../prisma/prisma.service';

@Injectable()
export class GetPublicCourierRouteUseCase {
  constructor(private prisma: PrismaService) {}

  async execute(token: string) {
    if (!token || typeof token !== 'string') {
      throw new NotFoundException('Rota não encontrada');
    }

    const transaction: any = await this.prisma.courierTransaction.findFirst({
      where: { publicToken: token },
      include: {
        courier: {
          select: {
            id: true,
            name: true,
            phone: true,
          },
        },
        store: {
          select: {
            id: true,
            title: true,
            storeSettings: {
              select: {
                storeName: true,
                phone: true,
                street: true,
                number: true,
                neighborhood: true,
                city: true,
                state: true,
                cep: true,
              },
            },
          },
        },
        orders: {
          select: {
            id: true,
            orderNumber: true,
            status: true,
            customerName: true,
            customerPhone: true,
            street: true,
            number: true,
            complement: true,
            neighborhood: true,
            city: true,
            state: true,
            cep: true,
            totalOrder: true,
            paymentMethod: true,
            paymentStatus: true,
            installments: true,
            amountProvided: true,
            changeAmount: true,
            createdAt: true,
            storeId: true,
          },
        },
      },
    });

    if (!transaction) {
      throw new NotFoundException('Rota não encontrada');
    }

    const metadata = (transaction.routeMetadata as any) || {};

    // Validar expiração (48h a partir de createdAt ou expiresAt)
    const expiresAt = metadata.expiresAt ? new Date(metadata.expiresAt) : new Date(transaction.createdAt.getTime() + 48 * 60 * 60 * 1000);
    if (Date.now() > expiresAt.getTime()) {
      throw new GoneException('Esta rota expirou após 48 horas');
    }

    // Ordenar paradas conforme a ordem salva em routeMetadata.orderIds
    const savedOrderIds: string[] = Array.isArray(metadata.orderIds) ? metadata.orderIds : [];
    const ordersMap = new Map<string, any>();
    
    // Filtrar pedidos que pertencem à mesma loja da transação (quando multi-tenant)
    (transaction.orders || []).forEach((o: any) => {
      if (!transaction.storeId || o.storeId === transaction.storeId) {
        ordersMap.set(o.id, o);
      }
    });

    const orderedOrders: any[] = [];
    savedOrderIds.forEach((id) => {
      const order = ordersMap.get(id);
      if (order) {
        orderedOrders.push(order);
        ordersMap.delete(id);
      }
    });

    // Se sobrou algum pedido não listado nos IDs (ex: fallback), inclui no final
    ordersMap.forEach((order) => {
      orderedOrders.push(order);
    });

    // Dados da loja para origem do mapa
    const storeSettings = transaction.store?.storeSettings;
    const storeAddress = storeSettings?.street
      ? `${storeSettings.street}, ${storeSettings.number || ''} - ${storeSettings.neighborhood || ''}, ${storeSettings.city || ''} - ${storeSettings.state || ''}`
      : '';

    return {
      id: transaction.id,
      token: transaction.publicToken,
      amount: Number(transaction.amount),
      description: transaction.description,
      createdAt: transaction.createdAt,
      expiresAt: expiresAt.toISOString(),
      startedAt: metadata.startedAt || null,
      returnToStore: !!metadata.returnToStore,
      store: {
        id: transaction.store?.id || null,
        name: storeSettings?.storeName || transaction.store?.title || 'Loja',
        phone: storeSettings?.phone || null,
        address: storeAddress,
        timezone: 'America/Sao_Paulo',
        stopsCoordinates: metadata.stopsCoordinates || {},
      },
      courier: {
        id: transaction.courier?.id || null,
        name: transaction.courier?.name || 'Motoboy',
        phone: transaction.courier?.phone || null,
      },
      orders: orderedOrders.map((o) => ({
        id: o.id,
        orderNumber: o.orderNumber,
        status: o.status,
        customerName: o.customerName,
        customerPhone: o.customerPhone,
        street: o.street,
        number: o.number,
        complement: o.complement,
        neighborhood: o.neighborhood,
        city: o.city,
        state: o.state,
        cep: o.cep,
        totalOrder: Number(o.totalOrder),
        paymentMethod: o.paymentMethod,
        paymentStatus: o.paymentStatus,
        installments: o.installments ?? 1,
        amountProvided: o.amountProvided ? Number(o.amountProvided) : null,
        changeAmount: o.changeAmount ? Number(o.changeAmount) : null,
        createdAt: o.createdAt,
      })),
    };
  }
}
