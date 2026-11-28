import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../../prisma/prisma.service';
import { getZonedStartAndEndDates } from '../../../../common/utils/date.utils';
import { isPixOnTerminal } from '../../../orders/domain/utils/pix-terminal';
import { findCourierRoutesOfDay, findReturnedOrders, groupCourierDay, type CourierDay } from '../utils/courier-day';

export interface CourierSettlement {
  date: string;
  /** Loja com "Pix na maquininha": o Pix vem no comprovante da maquininha do motoboy. */
  pixOnTerminal: boolean;
  couriers: CourierDay[];
}

/**
 * Acerto do motoboy: para cada motoboy, os pedidos das rotas enviadas no dia (com baixa ou não) e os
 * que voltaram sem entregar. Só leitura; a baixa é feita em ReceiveCourierOrdersUseCase.
 */
@Injectable()
export class GetCourierSettlementUseCase {
  constructor(private readonly prisma: PrismaService) {}

  async execute(date: string | undefined, courierId?: string): Promise<CourierSettlement> {
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(new Date(`${date}T00:00:00Z`).getTime())) {
      throw new BadRequestException('Informe a data no formato AAAA-MM-DD.');
    }
    const { startOfDay, endOfDay } = getZonedStartAndEndDates(date, date);
    const [routes, settings] = await Promise.all([
      findCourierRoutesOfDay(this.prisma, { gte: startOfDay, lte: endOfDay }, courierId || undefined),
      this.prisma.storeSettings.findFirst({ select: { paymentGateways: true } }),
    ]);
    const returned = await findReturnedOrders(this.prisma, routes, startOfDay);
    return { date, pixOnTerminal: isPixOnTerminal(settings as any), couriers: groupCourierDay(routes, returned) };
  }
}
