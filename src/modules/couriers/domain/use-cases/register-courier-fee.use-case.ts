import { Injectable } from '@nestjs/common';
import * as crypto from 'crypto';
import { PrismaService } from '../../../../../prisma/prisma.service';
import { EventsGateway } from '../../../events/events.gateway';

export interface RegisterCourierFeeInput {
  courierId: string;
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
    if (!data.courierId || !data.amount) {
      throw new Error('CourierId and amount are required');
    }

    const courier = await this.prisma.courier.findUnique({
      where: { id: data.courierId },
      select: { storeId: true },
    });

    // Gera token público imprevisível de 16 bytes (32 chars hex)
    const publicToken = crypto.randomBytes(16).toString('hex');
    const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();

    const metadata = {
      ...(data.routeMetadata || {}),
      orderIds: data.orderIds || [],
      returnToStore: !!data.returnToStore,
      expiresAt,
      startedAt: null,
    };

    let transaction: any;
    try {
      transaction = await this.prisma.courierTransaction.create({
        data: {
          courierId: data.courierId,
          type: 'FEE',
          amount: data.amount,
          description: data.description,
          storeId: courier?.storeId ?? null,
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
        transaction = await this.prisma.courierTransaction.create({
          data: {
            courierId: data.courierId,
            type: 'FEE',
            amount: data.amount,
            description: data.description,
            storeId: courier?.storeId ?? null,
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
        },
        data: {
          courierTransactionId: transaction.id,
        },
      });
      this.eventsGateway.notifyOrderUpdated({ id: 'route_updated', storeId: courier?.storeId });
    }

    return transaction;
  }
}
