import { BadRequestException, Injectable } from '@nestjs/common';
import * as crypto from 'crypto';
import { PrismaService } from '../../../../../prisma/prisma.service';
import { EventsGateway } from '../../../events/events.gateway';

export interface RegisterCourierFeeInput {
  /** Sem motoboy = rota aberta, para compartilhar no grupo (o primeiro que aceitar fica com ela). */
  courierId?: string | null;
  /** Loja de quem criou; obrigatória na rota aberta (sem motoboy para herdar a loja). */
  storeId?: string | null;
  amount: number;
  description: string;
  orderIds?: string[];
  returnToStore?: boolean;
  routeMetadata?: any;
}

@Injectable()
export class RegisterCourierFeeUseCase {
  constructor(private prisma: PrismaService, private eventsGateway: EventsGateway) {}

  async execute(data: RegisterCourierFeeInput) {
    if (!data.amount) {
      throw new BadRequestException('Informe o valor da taxa.');
    }

    const courier = data.courierId
      ? await this.prisma.courier.findUnique({
          where: { id: data.courierId },
          select: { storeId: true },
        })
      : null;
    if (data.courierId && !courier) {
      throw new BadRequestException('Motoboy não encontrado.');
    }
    if (courier?.storeId && data.storeId && courier.storeId !== data.storeId) {
      throw new BadRequestException('Motoboy não encontrado.');
    }
    const storeId = courier?.storeId ?? data.storeId ?? null;
    const isOpenRoute = !data.courierId;

    // Gera token público imprevisível de 16 bytes (32 chars hex)
    const publicToken = crypto.randomBytes(16).toString('hex');
    const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();

    const metadata = {
      ...(data.routeMetadata || {}),
      orderIds: data.orderIds || [],
      returnToStore: !!data.returnToStore,
      expiresAt,
      startedAt: null,
      status: isOpenRoute ? 'OPEN' : 'ASSIGNED',
      acceptedAt: null,
      deliveries: {},
    };

    let transaction: any;
    try {
      transaction = await this.prisma.courierTransaction.create({
        data: {
          courierId: data.courierId || null,
          type: 'FEE',
          amount: data.amount,
          description: data.description,
          storeId,
          publicToken,
          routeMetadata: metadata,
        },
      });
    } catch (error: any) {
      if (
        error?.message?.includes('publicToken') ||
        error?.code === 'P2021' ||
        error?.message?.includes('does not exist')
      ) {
        if (isOpenRoute) {
          throw new BadRequestException('A rota compartilhada precisa da atualização do banco da rota pública.');
        }
        transaction = await this.prisma.courierTransaction.create({
          data: {
            courierId: data.courierId || null,
            type: 'FEE',
            amount: data.amount,
            description: data.description,
            storeId,
          },
          select: {
            id: true,
            courierId: true,
            type: true,
            amount: true,
            description: true,
            storeId: true,
            date: true,
            createdAt: true,
          },
        });
      } else {
        throw error;
      }
    }

    if (data.orderIds && data.orderIds.length > 0) {
      await this.prisma.order.updateMany({
        where: {
          id: { in: data.orderIds },
          ...(storeId ? { storeId } : {}),
        },
        data: {
          courierTransactionId: transaction.id,
        },
      });
      this.eventsGateway.notifyOrderUpdated({ id: 'route_updated', storeId: storeId ?? undefined });
    }

    return transaction;
  }
}
