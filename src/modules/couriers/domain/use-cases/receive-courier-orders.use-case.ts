import { BadRequestException, ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { PrismaService } from '../../../../../prisma/prisma.service';
import { EventsGateway } from '../../../events/events.gateway';
import { LoyaltyService } from '../../../loyalty/domain/loyalty.service';
import { ReferralsService } from '../../../referrals/domain/referrals.service';
import {
  computeSettlementPayment,
  type PaymentRule,
  type SettlementPaymentMethod,
} from '../../../orders/domain/utils/settlement-payment';
import { isPixOnTerminal } from '../../../orders/domain/utils/pix-terminal';

export interface ReceiveCourierOrderItem {
  orderId: string;
  /** Forma em que o cliente pagou, se for diferente da do pedido. */
  paymentMethod?: SettlementPaymentMethod;
}

/**
 * Baixa em lote dos pedidos que o motoboy entregou ("Recebido" / "Receber todos").
 *
 * Tudo ou nada: valida todos os pedidos antes e grava numa só transação; se um pedido mudou nesse
 * meio tempo (já recebido, cancelado, saiu da rota), nada é gravado. A data do pagamento é a hora do
 * acerto (o acerto é feito no mesmo dia). Depois de gravar, avisa as telas e processa a fidelidade de
 * cada pedido, como o recebimento manual.
 */
@Injectable()
export class ReceiveCourierOrdersUseCase {
  constructor(
    private readonly prisma: PrismaService,
    private readonly eventsGateway: EventsGateway,
    private readonly loyaltyService: LoyaltyService,
    @Optional() private readonly referralsService?: ReferralsService,
  ) {}

  async execute(params: { items: ReceiveCourierOrderItem[]; storeId?: string | null }) {
    const items = params.items ?? [];
    if (items.length === 0) throw new BadRequestException('Nenhum pedido para receber.');
    const ids = items.map((i) => i.orderId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('Pedido repetido no acerto.');

    const storeWhere = params.storeId ? { storeId: params.storeId } : {};
    const orders: any[] = await this.prisma.order.findMany({
      where: { id: { in: ids }, ...storeWhere },
      include: { courierTransaction: { select: { type: true } } },
    });
    const byId = new Map(orders.map((o) => [o.id, o]));

    for (const item of items) {
      const o = byId.get(item.orderId);
      if (!o) throw new NotFoundException('Pedido não encontrado.');
      if (o.status === 'CANCELLED') throw new ConflictException(`O pedido #${o.orderNumber} está cancelado.`);
      if (o.paymentStatus === 'PAID') throw new ConflictException(`O pedido #${o.orderNumber} já foi recebido.`);
      if (!o.courierTransactionId || o.courierTransaction?.type !== 'FEE') {
        throw new ConflictException(`O pedido #${o.orderNumber} não está em rota de motoboy.`);
      }
    }

    const settings: any = await this.prisma.storeSettings.findFirst({
      where: storeWhere,
      select: { paymentRules: true, paymentGateways: true },
    });
    const rules = (settings?.paymentRules ?? []) as PaymentRule[];
    const pixOnTerminal = isPixOnTerminal(settings);
    const now = new Date();

    const updates = items.map((item) => {
      const o = byId.get(item.orderId);
      const payment = computeSettlementPayment(
        {
          paymentMethod: o.paymentMethod,
          itemsTotal: Number(o.itemsTotal),
          freight: Number(o.freight),
          paymentDiscount: Number(o.paymentDiscount),
          installmentSurcharge: Number(o.installmentSurcharge),
          couponDiscount: Number(o.couponDiscount),
          couponFreightDiscount: Number(o.couponFreightDiscount),
          receiptDiscount: Number(o.receiptDiscount),
          receiptSurcharge: Number(o.receiptSurcharge),
        },
        item.paymentMethod,
        rules,
        { pixOnTerminal },
      );
      return { order: o, payment };
    });

    await this.prisma.$transaction(async (tx) => {
      for (const { order, payment } of updates) {
        // Condicional: não grava se o pedido foi recebido/cancelado/tirado da rota ao mesmo tempo.
        const res = await tx.order.updateMany({
          where: {
            id: order.id,
            paymentStatus: 'PENDING',
            status: { not: 'CANCELLED' },
            courierTransactionId: order.courierTransactionId,
          },
          data: {
            paymentStatus: 'PAID',
            paymentDate: now,
            paymentMethod: payment.paymentMethod,
            paymentType: payment.paymentType,
            paymentDiscount: payment.paymentDiscount,
            installmentSurcharge: payment.installmentSurcharge,
            totalOrder: payment.totalOrder,
            totalReceived: payment.totalReceived,
            cardFee: payment.cardFee,
            installments: payment.installments,
          },
        });
        if (res.count === 0) {
          throw new ConflictException(
            `O pedido #${order.orderNumber} mudou durante o acerto. Nada foi recebido; atualize a tela e tente de novo.`,
          );
        }
      }
    }, { maxWait: 15000, timeout: 30000 });

    for (const { order, payment } of updates) {
      this.eventsGateway.notifyOrderUpdated({ ...order, ...payment, paymentStatus: 'PAID', paymentDate: now });
      this.loyaltyService
        .processOrderCompleted({
          id: order.id,
          storeId: order.storeId,
          customerPhone: order.customerPhone,
          customerName: order.customerName,
          totalOrder: payment.totalOrder,
        })
        .catch((err: unknown) => console.error('[Loyalty] Erro ao processar fidelidade no acerto do motoboy:', err));
      this.referralsService
        ?.rewardReferralForOrder(order.id)
        .catch((err: unknown) => console.error('[Referrals] Erro ao liberar prêmio no acerto do motoboy:', err));
    }

    return {
      received: updates.map(({ order, payment }) => ({
        orderId: order.id,
        orderNumber: order.orderNumber,
        paymentMethod: payment.paymentMethod,
        totalReceived: payment.totalReceived,
      })),
      total: Math.round(updates.reduce((acc, u) => acc + u.payment.totalReceived, 0) * 100) / 100,
    };
  }
}
