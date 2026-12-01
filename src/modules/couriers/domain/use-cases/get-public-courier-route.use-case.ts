import { Injectable, NotFoundException, GoneException } from '@nestjs/common';
import { PrismaService } from '../../../../../prisma/prisma.service';
import {
  firstName,
  getRouteExpiresAt,
  getRouteStatus,
  isRouteExpired,
  isRouteCourier,
  type CourierIdentityInput,
  readRouteMetadata,
} from '../utils/public-route';

@Injectable()
export class GetPublicCourierRouteUseCase {
  constructor(private prisma: PrismaService) {}

  /**
   * Sem nome e telefone do motoboy da rota devolve só uma prévia: bairros, quantidade de paradas e taxa.
   * O link vai para o grupo de WhatsApp; nome, telefone e endereço dos clientes só para quem entrou na rota.
   */
  async execute(token: string, identity?: CourierIdentityInput | null) {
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
            isActive: true,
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

    const metadata = readRouteMetadata(transaction.routeMetadata);

    // Validar expiração (48h a partir de createdAt ou expiresAt)
    const expiresAt = getRouteExpiresAt(metadata, transaction.createdAt);
    if (isRouteExpired(metadata, transaction.createdAt)) {
      throw new GoneException('Esta rota expirou após 48 horas');
    }

    const status = getRouteStatus(transaction.courierId);
    const hasAccess = status === 'ASSIGNED' && isRouteCourier(transaction.courier, identity);
    const deliveries = hasAccess ? metadata.deliveries || {} : {};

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

    const base = {
      id: transaction.id,
      token: transaction.publicToken,
      amount: Number(transaction.amount),
      description: transaction.description,
      createdAt: transaction.createdAt,
      expiresAt: expiresAt.toISOString(),
      startedAt: metadata.startedAt || null,
      returnToStore: !!metadata.returnToStore,
      status,
      access: hasAccess ? ('FULL' as const) : ('PREVIEW' as const),
      acceptedAt: metadata.acceptedAt || null,
    };

    if (!hasAccess) {
      return {
        ...base,
        store: {
          id: transaction.store?.id || null,
          name: storeSettings?.storeName || transaction.store?.title || 'Loja',
          phone: null,
          address: '',
          timezone: 'America/Sao_Paulo',
          stopsCoordinates: {},
        },
        // Só o primeiro nome: quem está no grupo vê que a rota já tem dono.
        courier: transaction.courier ? { id: null, name: firstName(transaction.courier.name), phone: null } : null,
        deliveries: {},
        orders: orderedOrders.map((o) => ({
          id: o.id,
          orderNumber: o.orderNumber,
          status: o.status,
          neighborhood: o.neighborhood,
          city: o.city,
        })),
      };
    }

    return {
      ...base,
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
      deliveries,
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
