import { BadRequestException, Injectable } from '@nestjs/common';
import { IOrdersRepository } from '../../../orders/domain/repositories/iorders.repository';
import { PrismaService } from '../../../../../prisma/prisma.service';
import { getZonedStartAndEndDates } from '../../../../common/utils/date.utils';
import {
  findCourierRoutesOfDay,
  findReturnedOrders,
  groupCourierDay,
  summarizeCourierDay,
  type CourierDaySummary,
} from '../../../couriers/domain/utils/courier-day';
import { isPixOnTerminal } from '../../../orders/domain/utils/pix-terminal';

const round2 = (value: number) => Math.round(value * 100) / 100;

export interface DailyCashCheckMethodTotal {
  method: string;
  total: number;
  orderCount: number;
}

export interface DailyCashCheckUnpaidOrder {
  id: string;
  orderNumber: number;
  customerName: string;
  paymentMethod: string | null;
  status: string;
  totalOrder: number;
  createdAt: Date;
  courierId: string | null;
  courierName: string | null;
}

export interface DailyCashCheck {
  date: string;
  totalReceived: number;
  orderCount: number;
  /** Uma linha por forma de pagamento gravada no pedido (o admin junta apelidos como "pix" e "Pix"). */
  methods: DailyCashCheckMethodTotal[];
  orders: Array<{
    id: string;
    orderNumber: number;
    customerName: string;
    paymentMethod: string | null;
    totalReceived: number;
    paymentDate: Date | null;
  }>;
  /** Pedidos feitos no dia, não cancelados e ainda não marcados como pagos (explicam sobras). */
  unpaidOrders: DailyCashCheckUnpaidOrder[];
  unpaidTotal: number;
  /**
   * O que ainda falta acertar com cada motoboy (rotas enviadas no dia). O detalhe de cada pedido,
   * as baixas e o "Voltou" ficam no Acerto do Motoboy (`GET /couriers/settlement`).
   */
  couriers: CourierDaySummary[];
  /** Lançamentos manuais do dia (entradas e saídas), só para referência na conferência. */
  transactions: Array<{
    id: string;
    type: string;
    category: string | null;
    amount: number;
    description: string;
    date: Date;
  }>;
}

/**
 * Conferência de caixa do dia: o que o sistema registrou como recebido em um dia (pela data de
 * pagamento, no fuso da loja), por forma de pagamento, mais o que ainda falta receber e o que está
 * pendente com os motoboys. Só leitura — nada é gravado; o admin compara com o contado.
 */
@Injectable()
export class GetDailyCashCheckUseCase {
  constructor(
    private readonly ordersRepo: IOrdersRepository,
    private readonly prisma: PrismaService,
  ) {}

  async execute(date: string | undefined): Promise<DailyCashCheck> {
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(new Date(`${date}T00:00:00Z`).getTime())) {
      throw new BadRequestException('Informe a data no formato AAAA-MM-DD.');
    }

    const { startOfDay, endOfDay } = getZonedStartAndEndDates(date, date);
    const dayRange = { gte: startOfDay, lte: endOfDay };

    const [orders, transactions, unpaid, routes] = await Promise.all([
      this.ordersRepo.findPaidOrdersByPaymentDateRange(startOfDay, endOfDay),
      this.prisma.cashTransaction.findMany({
        where: { date: dayRange },
        orderBy: { date: 'asc' },
      }),
      this.prisma.order.findMany({
        where: { createdAt: dayRange, paymentStatus: { not: 'PAID' }, status: { not: 'CANCELLED' } },
        select: {
          id: true,
          orderNumber: true,
          customerName: true,
          paymentMethod: true,
          status: true,
          totalOrder: true,
          createdAt: true,
          courierTransaction: { select: { courier: { select: { id: true, name: true } } } },
        },
        orderBy: { createdAt: 'asc' },
      }),
      findCourierRoutesOfDay(this.prisma, dayRange),
    ]);

    const byMethod = new Map<string, DailyCashCheckMethodTotal>();
    let totalReceived = 0;
    for (const order of orders) {
      const amount = Number(order.totalReceived) || 0;
      totalReceived += amount;
      const method = order.paymentMethod || 'Outros';
      const current = byMethod.get(method) ?? { method, total: 0, orderCount: 0 };
      current.total += amount;
      current.orderCount += 1;
      byMethod.set(method, current);
    }

    const unpaidOrders: DailyCashCheckUnpaidOrder[] = unpaid.map((o: any) => ({
      id: o.id,
      orderNumber: o.orderNumber,
      customerName: o.customerName,
      paymentMethod: o.paymentMethod ?? null,
      status: o.status,
      totalOrder: round2(Number(o.totalOrder) || 0),
      createdAt: o.createdAt,
      courierId: o.courierTransaction?.courier?.id ?? null,
      courierName: o.courierTransaction?.courier?.name ?? null,
    }));

    const [returned, settings] = await Promise.all([
      findReturnedOrders(this.prisma, routes, startOfDay),
      this.prisma.storeSettings.findFirst({ select: { paymentGateways: true } }),
    ]);
    const pixOnTerminal = isPixOnTerminal(settings as any);
    const couriers = groupCourierDay(routes, returned).map((day) => summarizeCourierDay(day, { pixOnTerminal }));

    return {
      date,
      totalReceived: round2(totalReceived),
      orderCount: orders.length,
      methods: [...byMethod.values()]
        .map((m) => ({ ...m, total: round2(m.total) }))
        .sort((a, b) => b.total - a.total),
      orders: orders.map((o) => ({
        id: o.id as string,
        orderNumber: o.orderNumber as number,
        customerName: o.customerName,
        paymentMethod: o.paymentMethod ?? null,
        totalReceived: round2(Number(o.totalReceived) || 0),
        paymentDate: (o.paymentDate as Date | null | undefined) ?? null,
      })),
      unpaidOrders,
      unpaidTotal: round2(unpaidOrders.reduce((acc, o) => acc + o.totalOrder, 0)),
      couriers,
      transactions: transactions.map((t) => ({
        id: t.id,
        type: t.type,
        category: t.category ?? null,
        amount: round2(Number(t.amount)),
        description: t.description,
        date: t.date,
      })),
    };
  }
}
