import {
  Injectable,
  NotFoundException,
  BadRequestException,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../../../../../prisma/prisma.service';
import {
  buildCancelImpact,
  buildReactivationImpact,
  loadOrderRoute,
  OrderRouteInfo,
} from '../../../couriers/domain/utils/courier-fee';
import { IOrdersRepository } from '../repositories/iorders.repository';
import { releaseFromOpenRoute } from '../utils/release-from-open-route';
import { Order, OrderStatus, PaymentStatus } from '../entities/order.entity';
import { ISettingsRepository } from '../../../settings/domain/repositories/isettings.repository';
import { EventsGateway } from '../../../events/events.gateway';
import { LoyaltyService } from '../../../loyalty/domain/loyalty.service';
import { ReferralsService } from '../../../referrals/domain/referrals.service';
import { UberDirectService } from '../../../uber/uber-direct.service';
import { isOrderPaid } from '../utils/order-paid';
import { pixTerminalPaymentType } from '../utils/pix-terminal';

@Injectable()
export class UpdateOrderStatusUseCase {
  constructor(
    private readonly ordersRepository: IOrdersRepository,
    private readonly settingsRepository: ISettingsRepository,
    private readonly eventsGateway: EventsGateway,
    private readonly loyaltyService: LoyaltyService,
    private readonly uberDirectService: UberDirectService,
    @Optional() private readonly referralsService?: ReferralsService,
    // Opcional só para os testes que montam o use case à mão; no app o Nest sempre injeta.
    @Optional() private readonly prisma?: PrismaService,
  ) {}

  /**
   * Muda status/pagamento. Quando o pedido está numa rota de motoboy e é cancelado ou reativado,
   * a resposta traz `courierImpact` para o admin ajustar a taxa da rota (nada é alterado sozinho).
   */
  async execute(
    id: string,
    payload: { status?: OrderStatus; paymentStatus?: PaymentStatus },
    currentUser?: { storeId?: string | null; role?: string } | null,
  ): Promise<Order> {
    const storeFilter =
      currentUser && currentUser.role !== 'SUPER_ADMIN'
        ? currentUser.storeId ?? '__NO_STORE__'
        : undefined;

    const existingOrder = await this.ordersRepository.findById(id, storeFilter);
    if (
      !existingOrder ||
      (currentUser &&
        currentUser.role !== 'SUPER_ADMIN' &&
        (!currentUser.storeId || existingOrder.storeId !== currentUser.storeId))
    ) {
      throw new NotFoundException(`Order with ID ${id} not found`);
    }

    if (!this.prisma || !payload.status) {
      return this.changeStatus(id, payload, existingOrder);
    }

    // Rota lida ANTES: a parte do pedido na taxa depende de quantos pedidos ativos a rota tinha.
    let routeBefore: OrderRouteInfo | null = null;
    try {
      routeBefore = await loadOrderRoute(this.prisma, id);
    } catch (routeErr) {
      console.error('[UpdateOrderStatus] Erro ao ler a rota do motoboy do pedido:', routeErr);
    }

    const result = await this.changeStatus(id, payload, existingOrder);

    try {
      const wasCancelled = routeBefore?.orderStatus === OrderStatus.CANCELLED;
      if (payload.status === OrderStatus.CANCELLED && !wasCancelled) {
        // Rota aberta (sem motoboy): o pedido sai dela e não há taxa de motoboy a ajustar.
        const released = await releaseFromOpenRoute(this.prisma, this.eventsGateway, result, routeBefore);
        result.courierImpact = released ? null : buildCancelImpact(routeBefore);
      } else if (wasCancelled && payload.status !== OrderStatus.CANCELLED && routeBefore?.tx) {
        result.courierImpact = buildReactivationImpact(await loadOrderRoute(this.prisma, id));
      }
    } catch (impactErr) {
      console.error('[UpdateOrderStatus] Erro ao calcular o impacto na taxa do motoboy:', impactErr);
    }
    return result;
  }

  private async changeStatus(
    id: string,
    payload: { status?: OrderStatus; paymentStatus?: PaymentStatus },
    existingOrder?: Order,
  ): Promise<Order> {
    const order = existingOrder || (await this.ordersRepository.findById(id));
    if (!order) {
      throw new NotFoundException(`Order with ID ${id} not found`);
    }

    const previousStatus = order.status;
    const previousPaymentStatus = order.paymentStatus;
    let referralNotice: string | null = null;

    try {
      if (payload.status === 'CANCELLED' && order.status !== 'CANCELLED') {
        const canceledOrder = await this.ordersRepository.cancelAndRestoreStock(id);
        
        // Reverte resgates ou pontuações de fidelidade vinculadas ao pedido cancelado
        try {
          await this.loyaltyService.revertOrderLoyalty(id);
          await this.referralsService?.revertOrderReferral(id);
        } catch (loyaltyErr) {
          console.error('[UpdateOrderStatus] Erro ao reverter fidelidade do pedido cancelado:', loyaltyErr);
        }

        this.eventsGateway.notifyCatalogRefresh(canceledOrder.storeId);
        this.eventsGateway.notifyOrderUpdated(canceledOrder);
        
        // If paymentStatus is also passed (unlikely but possible), apply it after cancellation
        if (payload.paymentStatus) {
           canceledOrder.paymentStatus = payload.paymentStatus;
           return await this.ordersRepository.save(canceledOrder);
        }
        return canceledOrder;
      }

      // Se estamos recuperando um pedido cancelado para outro status
      if (order.status === 'CANCELLED' && payload.status && payload.status !== 'CANCELLED') {
        const recoveredOrder = await this.ordersRepository.recoverAndDecrementStock(id, payload.status);
        // Indicação cancelada junto com o pedido volta para Pendente se ainda couber; senão, o admin vê o motivo
        referralNotice =
          (await this.referralsService?.reactivateReferralForRecoveredOrder(
            id,
          )) ?? null;
        this.eventsGateway.notifyCatalogRefresh(recoveredOrder.storeId);
        this.eventsGateway.notifyOrderUpdated(recoveredOrder);
        
        // Atribui o novo pedido para a variável order para continuar o fluxo (ex: atualizar paymentStatus)
        Object.assign(order, recoveredOrder);
      } else if (payload.status) {
        order.status = payload.status;
      }
      if (payload.paymentStatus) {
        order.paymentStatus = payload.paymentStatus;
        if (payload.paymentStatus === PaymentStatus.PAID) {
          order.paymentDate = new Date();

          if (!order.totalReceived || order.totalReceived === 0) {
            let initialDiscount =
              (order.couponDiscount || 0) + (order.couponFreightDiscount || 0);
            // Fix for FREE_SHIPPING coupons that might have 0 discount saved
            if (
              order.coupon &&
              order.coupon.type === 'FREE_SHIPPING' &&
              initialDiscount === 0
            ) {
              initialDiscount = order.freight || 0;
              order.couponFreightDiscount = initialDiscount;
            }

            const baseTotal = (order.itemsTotal || 0) + (order.freight || 0);
            const totalDiscount = initialDiscount;
            const amountForFee = baseTotal - totalDiscount;
            const productDiscount = order.couponDiscount || 0;
            const baseForPix = Math.max(
              0,
              (order.itemsTotal || 0) - productDiscount,
            );

            let pixDiscount = 0;
            let cardSurcharge = 0;

            const methodMap: Record<string, string> = {
              'Cartão de Crédito': 'credit',
              'Cartão de Débito': 'debit',
              PIX: 'pix',
              Dinheiro: 'cash',
              'credito': 'credit',
              'debito': 'debit',
              'pix': 'pix',
              'dinheiro': 'cash',
              'credit': 'credit',
              'debit': 'debit',
              'cash': 'cash',
              'Vale Refeição': 'meal_voucher',
              'vale refeição': 'meal_voucher',
              'vale_refeicao': 'meal_voucher',
              'meal_voucher': 'meal_voucher',
              'Vale Alimentação': 'food_voucher',
              'vale alimentação': 'food_voucher',
              'vale_alimentacao': 'food_voucher',
              'food_voucher': 'food_voucher',
            };

            const normalizedMethod = methodMap[order.paymentMethod || ''];

            if (normalizedMethod) {
              const settings = await this.settingsRepository.get();
              if (settings && Array.isArray(settings.paymentRules)) {
                const rules = settings.paymentRules;

                // PIX Discount
                if (normalizedMethod === 'pix') {
                  const pixRule = rules.find(
                    (r) => r.paymentMethod === 'pix' && r.type === 'discount',
                  );
                  if (pixRule && typeof pixRule.value === 'number') {
                    pixDiscount =
                      Math.round(baseForPix * (pixRule.value / 100) * 100) /
                      100;
                  }
                }

                // Card Surcharge (Passed to Customer)
                if (normalizedMethod === 'credit') {
                  const inst = order.installments || 1;
                  const surchargeRule = rules.find(
                    (r) =>
                      r.paymentMethod === 'credit' &&
                      r.type === 'charge' &&
                      inst >= (r.parcelaMin || 0) &&
                      inst <= (r.parcelaMax || 99),
                  );
                  if (
                    surchargeRule &&
                    typeof surchargeRule.value === 'number' &&
                    surchargeRule.passedToCustomer !== false
                  ) {
                    cardSurcharge =
                      Math.round(
                        amountForFee * (surchargeRule.value / 100) * 100,
                      ) / 100;
                  }
                } else if (normalizedMethod === 'debit') {
                  const surchargeRule = rules.find(
                    (r) => r.paymentMethod === 'debit' && r.type === 'charge',
                  );
                  if (
                    surchargeRule &&
                    typeof surchargeRule.value === 'number' &&
                    surchargeRule.passedToCustomer !== false
                  ) {
                    cardSurcharge =
                      Math.round(
                        amountForFee * (surchargeRule.value / 100) * 100,
                      ) / 100;
                  }
                }

                // Calculate standard total to check if there is a manual override
                const previousCalculatedTotal =
                  Math.round(
                    (baseTotal +
                      (order.installmentSurcharge || 0) +
                      (order.receiptSurcharge || 0) -
                      (order.paymentDiscount || 0) -
                      totalDiscount) *
                      100,
                  ) / 100;

                const isCustomTotal = order.totalOrder && order.totalOrder !== previousCalculatedTotal;

                const calculatedTotal =
                  Math.round(
                    (baseTotal +
                      cardSurcharge +
                      (order.receiptSurcharge || 0) -
                      pixDiscount -
                      totalDiscount) *
                      100,
                  ) / 100;
                  
                if (isCustomTotal) {
                  order.totalReceived = order.totalOrder;
                } else {
                  // Keep the existing paymentDiscount and installmentSurcharge
                  // unless they don't exist, in which case use the calculated ones.
                  order.paymentDiscount = order.paymentDiscount !== undefined ? order.paymentDiscount : pixDiscount;
                  order.installmentSurcharge = order.installmentSurcharge !== undefined ? order.installmentSurcharge : cardSurcharge;
                  
                  // Recalculate based on the preserved or new discounts
                  const preservedCalculatedTotal = Math.round(
                    (baseTotal +
                      (order.installmentSurcharge || 0) +
                      (order.receiptSurcharge || 0) -
                      (order.paymentDiscount || 0) -
                      totalDiscount) * 100
                  ) / 100;
                  
                  order.totalReceived = preservedCalculatedTotal;
                  order.totalOrder = preservedCalculatedTotal;
                }
              } else {
                order.totalReceived =
                  Math.round(
                    (baseTotal +
                      (order.receiptSurcharge || 0) -
                      totalDiscount) *
                      100,
                  ) / 100;
                order.totalOrder = order.totalReceived;
              }
            } else {
              order.totalReceived =
                Math.round(
                  (baseTotal + (order.receiptSurcharge || 0) - totalDiscount) *
                    100,
                ) / 100;
              order.totalOrder = order.totalReceived;
            }
          }

          // Card Fee (Kept by Shop) - Calculate always when status is PAID
          let cardFee = 0;
          const methodMap: Record<string, string> = {
            'Cartão de Crédito': 'credit',
            'Cartão de Débito': 'debit',
            PIX: 'pix',
            Dinheiro: 'cash',
            'credito': 'credit',
            'debito': 'debit',
            'pix': 'pix',
            'dinheiro': 'cash',
            'credit': 'credit',
            'debit': 'debit',
            'cash': 'cash',
            'Vale Refeição': 'meal_voucher',
            'vale refeição': 'meal_voucher',
            'vale_refeicao': 'meal_voucher',
            'meal_voucher': 'meal_voucher',
            'Vale Alimentação': 'food_voucher',
            'vale alimentação': 'food_voucher',
            'vale_alimentacao': 'food_voucher',
            'food_voucher': 'food_voucher',
          };

          const normalizedMethod = methodMap[order.paymentMethod || ''] || (order.paymentMethod ? order.paymentMethod.toLowerCase() : '');

          if (normalizedMethod) {
            const settings = await this.settingsRepository.get();
            if (settings && Array.isArray(settings.paymentRules)) {
              const rules = settings.paymentRules;
              let matchingRule: any = null;
              if (normalizedMethod === 'credit') {
                const inst = order.installments || 1;
                matchingRule = rules.find(
                  (r) =>
                    r.paymentMethod === 'credit' &&
                    r.type === 'charge' &&
                    inst >= (r.parcelaMin || 0) &&
                    inst <= (r.parcelaMax || 99),
                );
              } else {
                matchingRule = rules.find(
                  (r) =>
                    r.paymentMethod === normalizedMethod &&
                    r.type === 'charge',
                );
              }

              if (matchingRule && typeof matchingRule.value === 'number') {
                const amountForCardFee = order.totalReceived || order.totalOrder || 0;
                const rawFee = amountForCardFee * (matchingRule.value / 100);
                cardFee = Math.round(rawFee * 100) / 100;
              }
            }
          }

          order.cardFee = cardFee;
        } else if (payload.paymentStatus === PaymentStatus.PENDING) {
          order.paymentDate = null as any; // Prisma requires null or undefined based on schema
          order.totalReceived = 0;
          order.cardFee = 0;

          // Pix na maquininha: voltar para pendente não deixa o Pix `online` (seria tratado como já pago)
          const storeSettings = await this.settingsRepository.get().catch(() => null);
          order.paymentType = pixTerminalPaymentType(order, storeSettings) ?? order.paymentType;
        }
      }

      // Se o pedido estava pago ou concluído e agora NÃO está mais pago NEM concluído (ex: voltou para Pendente), estorna os pontos/selos concedidos
      const wasEarned = previousPaymentStatus === PaymentStatus.PAID || previousStatus === OrderStatus.COMPLETED;
      const isNowEarned = order.paymentStatus === PaymentStatus.PAID || order.status === OrderStatus.COMPLETED;
      if (wasEarned && !isNowEarned) {
        try {
          await this.loyaltyService.revertOrderLoyalty(id);
          // Pagamento desfeito: a indicação volta a Pendente (paga de novo, premia de novo); só cancelamento cancela
          if (order.status === OrderStatus.CANCELLED) {
            await this.referralsService?.revertOrderReferral(id);
          } else {
            await this.referralsService?.reopenReferralForUnpaidOrder(id);
          }
        } catch (loyaltyErr) {
          console.error('[UpdateOrderStatus] Erro ao estornar fidelidade ao voltar pedido para Pendente:', loyaltyErr);
        }
      }

      const savedOrder = await this.ordersRepository.save(order);
      this.eventsGateway.notifyOrderUpdated(savedOrder);
      if (referralNotice) savedOrder.referralNotice = referralNotice;
      this.eventsGateway.notifyCatalogRefresh(savedOrder.storeId); // estoque pode ter mudado

      // Atribuição de selos de fidelidade quando o pedido for concluído ou pago
      if (savedOrder.status === OrderStatus.COMPLETED || savedOrder.paymentStatus === PaymentStatus.PAID) {
        this.loyaltyService.processOrderCompleted({
          id: savedOrder.id,
          storeId: savedOrder.storeId,
          customerPhone: savedOrder.customerPhone,
          customerName: savedOrder.customerName,
          totalOrder: savedOrder.totalOrder,
        }).catch((err) => {
          console.error('[Loyalty] Erro ao processar selo de fidelidade:', err);
        });
        this.referralsService?.rewardReferralForOrder(savedOrder.id).catch((err) => {
          console.error('[Referrals] Erro ao liberar prêmio de indicação:', err);
        });
      }

      // Disparo automático do Uber Direct quando o pedido for marcado como SEPARADO (CONFIRMED)
      if (
        savedOrder.status === OrderStatus.CONFIRMED &&
        previousStatus !== OrderStatus.CONFIRMED &&
        savedOrder.deliveryModality === 'DELIVERY' &&
        !savedOrder.uberDeliveryId
      ) {
        // Apenas disparar Uber automático se for PIX ou Cartão já pago online (só ida)
        const isPaidOrder = isOrderPaid(savedOrder);

        if (!isPaidOrder) {
          // Pedidos com pagamento na entrega (dinheiro / maquininha de cartão) não chamam Uber automático,
          // pois exigem que o entregador volte para a loja com a maquininha ou o dinheiro.
          return savedOrder;
        }
        this.uberDirectService.getStoreUberSettings(savedOrder.storeId || '').then((uberConfig) => {
          if (uberConfig && uberConfig.enabled && uberConfig.autoDispatch) {
            const delayMs = (uberConfig.dispatchDelayMinutes ?? 0) * 60 * 1000;
            const doDispatch = () => {
              this.uberDirectService.processStoreAutomaticDispatch(savedOrder.storeId || '', savedOrder.id).then((res) => {
                if (res?.tracking_url || res?.trackingUrl) {
                  savedOrder.uberDeliveryId = res.id;
                  savedOrder.uberTrackingUrl = res.tracking_url || res.trackingUrl;
                  savedOrder.uberDeliveryStatus = res.status;
                  this.eventsGateway.notifyOrderUpdated(savedOrder);
                }
              }).catch((uberErr) => {
                console.error('[UpdateOrderStatus] Erro ao disparar Uber Direct automático:', uberErr.message || uberErr);
              });
            };
            if (delayMs > 0) {
              setTimeout(doDispatch, delayMs);
            } else {
              doDispatch();
            }
          }
        }).catch((err) => {
          console.error('[UpdateOrderStatus] Erro ao verificar configurações Uber:', err);
        });
      }

      // Se o pedido foi concluído/entregue, marcar qualquer brinde resgatado como entregue
      if (savedOrder.status === OrderStatus.COMPLETED) {
        this.loyaltyService.markRedemptionDeliveredByOrderId(savedOrder.id).catch((err) => {
          console.error('[Loyalty] Erro ao marcar brinde como entregue:', err);
        });
      }

      return savedOrder;
    } catch (error: any) {
      throw new BadRequestException(error.message);
    }
  }
}
