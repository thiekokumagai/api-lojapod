import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TenantContextService } from '../../tenant/tenant-context.service';
import { UpdateLoyaltyProgramDto } from '../application/dto/update-loyalty-program.dto';
import { ManualAdjustStampDto } from '../application/dto/manual-adjust-stamp.dto';
import { GrantLoyaltyRewardDto } from '../application/dto/grant-loyalty-reward.dto';
import { getZonedStartAndEndDates } from '../../../common/utils/date.utils';
import { EventsGateway } from '../../events/events.gateway';
import { calculateLoyaltyEarning } from './utils/calculate-loyalty-earning';

/** Dados do pedido usados para prever quanto ele vai render na fidelidade. */
export interface LoyaltyStatusOrderRef {
  id?: string | null;
  totalOrder?: unknown;
  status?: string | null;
}

@Injectable()
export class LoyaltyService {
  private readonly logger = new Logger(LoyaltyService.name);
  private readonly TIMEZONE = 'America/Campo_Grande';

  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContextService: TenantContextService,
    private readonly eventsGateway: EventsGateway,
  ) {}

  private cleanPhone(phone: string): string {
    return phone.replace(/\D/g, '');
  }

  /**
   * Retorna a data e hora atual no fuso da loja (America/Campo_Grande)
   */
  getNowInStoreTimezone(): Date {
    const nowStr = new Date().toLocaleString('en-US', { timeZone: this.TIMEZONE });
    return new Date(nowStr);
  }

  /**
   * Calcula a data de expiração para as 23:59:59.999 no fuso da loja
   */
  calculateExpirationDate(validityDays: number, fromDate?: Date): Date {
    const baseDate = fromDate || new Date();
    const targetDate = new Date(baseDate.getTime() + validityDays * 24 * 60 * 60 * 1000);
    const { endOfDay } = getZonedStartAndEndDates(targetDate, targetDate, this.TIMEZONE);
    return endOfDay;
  }

  /**
   * Verifica se uma data já expirou levando em consideração o fuso da loja
   */
  isDateExpired(expiresAt: Date | null | undefined): boolean {
    if (!expiresAt) return false;
    return new Date().getTime() > new Date(expiresAt).getTime();
  }

  /**
   * Obtém as configurações do programa de fidelidade da loja atual
   */
  async getProgram() {
    const storeId = this.tenantContextService.getStoreId();
    if (!storeId) return null;

    let program = await this.prisma.loyaltyProgram.findUnique({
      where: { storeId },
    });

    if (!program) {
      program = await this.prisma.loyaltyProgram.create({
        data: {
          storeId,
          isActive: false,
          type: 'FREE_PRODUCT',
          stampsRequired: 10,
          minOrderValue: 0,
          validityDays: 30,
          rewardText: 'Ganhe 1 Produto ou Desconto Especial',
          pointsPerReal: 1.0,
          pointsRedemptionValue: 0.05,
          cashbackPercent: 5.0,
        },
      });
    }

    return program;
  }

  /**
   * Atualiza as configurações do programa de fidelidade
   */
  async updateProgram(dto: UpdateLoyaltyProgramDto) {
    const storeId = this.tenantContextService.getStoreId();
    if (!storeId) throw new Error('Store ID required');

    return this.prisma.loyaltyProgram.upsert({
      where: { storeId },
      create: {
        storeId,
        isActive: dto.isActive ?? false,
        type: dto.type ?? 'FREE_PRODUCT',
        stampsRequired: dto.stampsRequired ?? 10,
        minOrderValue: dto.minOrderValue ?? 0,
        validityDays: dto.validityDays ?? 30,
        rewardText: dto.rewardText ?? 'Ganhe 1 Produto ou Desconto Especial',
        rewardCouponCode: dto.rewardCouponCode,
        rewardDiscount: dto.rewardDiscount,
        pointsPerReal: dto.pointsPerReal ?? 1.0,
        pointsRedemptionValue: dto.pointsRedemptionValue ?? 0.05,
        minPointsToRedeem: dto.minPointsToRedeem ?? 0,
        cashbackPercent: dto.cashbackPercent ?? 5.0,
        progressiveTiers: dto.progressiveTiers ?? null,
      },
      update: {
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        ...(dto.type !== undefined ? { type: dto.type } : {}),
        ...(dto.stampsRequired !== undefined ? { stampsRequired: dto.stampsRequired } : {}),
        ...(dto.minOrderValue !== undefined ? { minOrderValue: dto.minOrderValue } : {}),
        ...(dto.validityDays !== undefined ? { validityDays: dto.validityDays } : {}),
        ...(dto.rewardText !== undefined ? { rewardText: dto.rewardText } : {}),
        ...(dto.rewardCouponCode !== undefined ? { rewardCouponCode: dto.rewardCouponCode } : {}),
        ...(dto.rewardDiscount !== undefined ? { rewardDiscount: dto.rewardDiscount } : {}),
        ...(dto.pointsPerReal !== undefined ? { pointsPerReal: dto.pointsPerReal } : {}),
        ...(dto.pointsRedemptionValue !== undefined ? { pointsRedemptionValue: dto.pointsRedemptionValue } : {}),
        ...(dto.minPointsToRedeem !== undefined ? { minPointsToRedeem: dto.minPointsToRedeem } : {}),
        ...(dto.cashbackPercent !== undefined ? { cashbackPercent: dto.cashbackPercent } : {}),
        ...(dto.progressiveTiers !== undefined ? { progressiveTiers: dto.progressiveTiers } : {}),
      },
    });
  }

  /**
   * Obtém o cartão de fidelidade do cliente pelo telefone (e atualiza status expirado se necessário)
   */
  async getCustomerCard(phone?: string) {
    const storeId = this.tenantContextService.getStoreId();
    if (!storeId) return null;

    const program = await this.getProgram();

    const cleanPhone = phone ? this.cleanPhone(phone) : '';
    if (!cleanPhone || cleanPhone.length < 8) {
      return {
        card: null,
        program,
      };
    }

    let card = await this.prisma.loyaltyCard.findFirst({
      where: {
        storeId,
        customerPhone: {
          contains: cleanPhone.slice(-8), // flexibilidade para matching
        },
      },
      include: {
        redemptions: {
          where: { status: 'PENDING_DELIVERY' },
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    if (card) {
      // Lazy Check de expiração
      if (card.status === 'ACTIVE' && card.expiresAt && this.isDateExpired(card.expiresAt)) {
        card = await this.prisma.loyaltyCard.update({
          where: { id: card.id },
          data: {
            status: 'EXPIRED',
            currentStamps: 0,
            pointsBalance: 0,
            cashbackBalance: 0,
          },
          include: {
            redemptions: {
              where: { status: 'PENDING_DELIVERY' },
              orderBy: { createdAt: 'desc' },
            },
          },
        });

        await this.prisma.loyaltyTransaction.create({
          data: {
            storeId,
            loyaltyCardId: card.id,
            type: 'EXPIRED',
            stampsCount: 0,
            description: 'Ciclo do cartão expirou por ultrapassar a data limite de validade.',
          },
        });
      }

      // Sincroniza totalCompleted com o total de resgates concluídos (DELIVERED)
      const deliveredCount = await this.prisma.loyaltyRewardRedemption.count({
        where: { loyaltyCardId: card.id, status: 'DELIVERED' },
      });
      if (deliveredCount > 0 && card.totalCompleted !== deliveredCount) {
        card = {
          ...card,
          totalCompleted: deliveredCount,
        };
      }
    }

    return {
      card,
      program,
    };
  }

  /**
   * Resumo enxuto e sem PII do estado atual de fidelidade do cliente para impressão.
   * Best-effort: nunca lança erro para não bloquear criação, consulta ou impressão de pedidos.
   */
  async getOrderLoyaltyStatus(
    customerPhone?: string | null,
    storeIdOverride?: string | null,
    order?: LoyaltyStatusOrderRef | null,
  ) {
    try {
      const storeId = storeIdOverride || this.tenantContextService.getStoreId();
      if (!storeId) return null;

      const program = await this.prisma.loyaltyProgram.findUnique({
        where: { storeId },
      });
      if (!program || !program.isActive) return null;

      const cleanPhone = customerPhone ? this.cleanPhone(customerPhone) : '';
      let card: any = null;
      if (cleanPhone.length >= 8) {
        card = await this.prisma.loyaltyCard.findUnique({
          where: {
            storeId_customerPhone: {
              storeId,
              customerPhone: cleanPhone,
            },
          },
        });
        if (!card) {
          const phoneVariations = [
            cleanPhone,
            cleanPhone.replace(/^55/, ''),
            cleanPhone.startsWith('55') ? cleanPhone : `55${cleanPhone}`,
          ];
          card = await this.prisma.loyaltyCard.findFirst({
            where: {
              storeId,
              customerPhone: { in: phoneVariations },
            },
          });
        }
      }

      const isExpired =
        !!card &&
        (card.status === 'EXPIRED' || this.isDateExpired(card.expiresAt));
      const isResetCycle = !card || isExpired || card.status === 'REDEEMED';

      const currentStamps = isResetCycle ? 0 : card.currentStamps || 0;
      const pointsBalance = isResetCycle ? 0 : Number(card.pointsBalance || 0);
      const cashbackBalance = isResetCycle
        ? 0
        : Number(card.cashbackBalance || 0);

      let currentTierPercent = 0;
      if (program.type === 'PROGRESSIVE_DISCOUNT') {
        const rawTiers =
          Array.isArray(program.progressiveTiers) &&
          program.progressiveTiers.length > 0
            ? (program.progressiveTiers as Array<{
                minOrders?: number;
                discountPercent?: number;
              }>)
            : [
                { minOrders: 3, discountPercent: 3 },
                { minOrders: 5, discountPercent: 5 },
                { minOrders: 10, discountPercent: 10 },
              ];
        for (const tier of rawTiers) {
          const minOrders = Number(tier?.minOrders || 0);
          const pct = Number(tier?.discountPercent || 0);
          if (currentStamps >= minOrders && pct > currentTierPercent) {
            currentTierPercent = pct;
          }
        }
      }

      const { pending, credited } = await this.getOrderEarning(
        storeId,
        program,
        order,
      );

      return {
        programType: program.type,
        rewardText: program.rewardText,
        currentStamps,
        stampsRequired: program.stampsRequired || 10,
        pointsBalance,
        cashbackBalance,
        totalCompleted: card?.totalCompleted || 0,
        currentTierPercent,
        status: !card ? 'NEW' : isExpired ? 'EXPIRED' : card.status,
        pendingStamps: pending?.stamps ?? 0,
        pendingPoints: pending?.points ?? 0,
        pendingCashback: pending?.cashback ?? 0,
        // Este pedido já pontuou (selo/pontos/cashback creditados): reimpressão mostra a fidelidade
        orderEarned: credited,
      };
    } catch (err) {
      this.logger.error(
        '[Loyalty] Erro ao consultar status de fidelidade para impressão:',
        err,
      );
      return null;
    }
  }

  /**
   * Quanto o pedido ainda vai render quando for pago/concluído (`pending`) e se ele já foi creditado (`credited`).
   * `pending` é nulo quando o pedido já foi creditado (reimpressão), foi cancelado, usou brinde
   * descartável ou não atinge o valor mínimo — mesmas regras de processOrderCompleted.
   */
  private async getOrderEarning(
    storeId: string,
    program: Parameters<typeof calculateLoyaltyEarning>[0],
    order?: LoyaltyStatusOrderRef | null,
  ) {
    const none = { pending: null, credited: false };
    if (!order?.id || order.status === 'CANCELLED') return none;

    const earning = calculateLoyaltyEarning(program, order.totalOrder);
    if (!earning) return none;

    const [existingEarn, redemption] = await Promise.all([
      this.prisma.loyaltyTransaction.findFirst({
        where: {
          storeId,
          orderId: order.id,
          type: { in: ['EARN_STAMP', 'EARN_POINTS', 'EARN_CASHBACK'] },
        },
        select: { id: true },
      }),
      this.prisma.loyaltyRewardRedemption.findFirst({
        where: { storeId, orderId: order.id },
        select: { rewardType: true },
      }),
    ]);

    if (existingEarn) return { pending: null, credited: true };
    if (redemption && redemption.rewardType !== 'PROGRESSIVE_DISCOUNT')
      return none;

    return { pending: earning, credited: false };
  }

  /**
   * Atribui selos, pontos ou cashback por pedido pago/concluído
   */
  async processOrderCompleted(order: {
    id: string;
    storeId?: string | null;
    customerPhone: string;
    customerName?: string;
    totalOrder: any;
  }) {
    if (!order.storeId || !order.customerPhone) return;

    const program = await this.prisma.loyaltyProgram.findUnique({
      where: { storeId: order.storeId },
    });

    if (!program || !program.isActive) {
      return;
    }

    const earning = calculateLoyaltyEarning(program, order.totalOrder);
    if (!earning) {
      this.logger.log(`Pedido ${order.id} abaixo do valor mínimo para pontuar no programa de fidelidade.`);
      return;
    }

    const cleanPhone = this.cleanPhone(order.customerPhone);

    // Evita duplicidade de pontuação para o mesmo pedido ativo
    const existingTx = await this.prisma.loyaltyTransaction.findFirst({
      where: {
        storeId: order.storeId,
        orderId: order.id,
        type: { in: ['EARN_STAMP', 'EARN_POINTS', 'EARN_CASHBACK'] },
      },
    });

    if (existingTx) {
      return;
    }

    // Se este pedido já contém um resgate de brinde/recompensa descartável (ex: produto grátis ou pontos), não pontua novo selo.
    // Mas se for PROGRESSIVE_DISCOUNT, é acumulativo: este pedido CONTA como mais um pedido realizado!
    const orderRedemption = await this.prisma.loyaltyRewardRedemption.findFirst({
      where: {
        storeId: order.storeId,
        orderId: order.id,
      },
    });

    if (orderRedemption && orderRedemption.rewardType !== 'PROGRESSIVE_DISCOUNT') {
      this.logger.log(`Pedido ${order.id} contém resgate de recompensa descartável (${orderRedemption.rewardTitle}). Não pontuará nova fidelidade.`);
      return;
    }

    let card = await this.prisma.loyaltyCard.findUnique({
      where: {
        storeId_customerPhone: {
          storeId: order.storeId,
          customerPhone: cleanPhone,
        },
      },
    });

    if (!card) {
      const phoneVariations = [
        cleanPhone,
        cleanPhone.replace(/^55/, ''),
        cleanPhone.startsWith('55') ? cleanPhone : `55${cleanPhone}`,
      ];
      card = await this.prisma.loyaltyCard.findFirst({
        where: {
          storeId: order.storeId,
          customerPhone: { in: phoneVariations },
        },
      });
    }

    const now = new Date();
    const newExpiresAt = this.calculateExpirationDate(program.validityDays, now);

    // Cálculos dependendo do tipo de programa
    const pointsToAdd = earning.points;
    const cashbackToAdd = earning.cashback;

    const hasFreeProductReward = program.type === 'FREE_PRODUCT' || program.type === 'HYBRID';

    if (!card) {
      const isCompleted = hasFreeProductReward && 1 >= program.stampsRequired;
      card = await this.prisma.loyaltyCard.create({
        data: {
          storeId: order.storeId,
          customerPhone: cleanPhone,
          customerName: order.customerName,
          currentStamps: 1,
          pointsBalance: pointsToAdd,
          cashbackBalance: cashbackToAdd,
          totalCompleted: 0,
          startedAt: now,
          expiresAt: newExpiresAt,
          status: isCompleted ? 'COMPLETED' : 'ACTIVE',
        },
      });
    } else {
      const isCardExpired = card.status === 'EXPIRED' || (card.expiresAt && this.isDateExpired(card.expiresAt));

      // Se o cartão anterior expirou ou foi resgatado, este pedido inicia um NOVO ciclo (1 selo)
      const baseStamps = isCardExpired || card.status === 'REDEEMED' ? 0 : card.currentStamps;
      const basePoints = isCardExpired ? 0 : Number(card.pointsBalance);
      const baseCashback = isCardExpired ? 0 : Number(card.cashbackBalance);

      const newStamps = baseStamps + 1;
      const newPoints = basePoints + pointsToAdd;
      const newCashback = baseCashback + cashbackToAdd;
      const isCompleted = hasFreeProductReward && newStamps >= program.stampsRequired;

      card = await this.prisma.loyaltyCard.update({
        where: { id: card.id },
        data: {
          currentStamps: newStamps,
          pointsBalance: newPoints,
          cashbackBalance: newCashback,
          status: isCompleted ? 'COMPLETED' : 'ACTIVE',
          customerName: order.customerName || card.customerName,
          startedAt: isCardExpired || !card.startedAt ? now : card.startedAt,
          expiresAt: isCardExpired || !card.expiresAt ? newExpiresAt : card.expiresAt,
        },
      });
    }

    // Registra transação
    await this.prisma.loyaltyTransaction.create({
      data: {
        storeId: order.storeId,
        loyaltyCardId: card.id,
        orderId: order.id,
        type:
          program.type === 'CASHBACK'
            ? 'EARN_CASHBACK'
            : program.type === 'POINTS_DISCOUNT'
            ? 'EARN_POINTS'
            : 'EARN_STAMP',
        stampsCount: 1,
        pointsAmount: pointsToAdd,
        cashbackAmount: cashbackToAdd,
        description: `Pontuação referente ao Pedido #${order.id.slice(-6).toUpperCase()}`,
      },
    });

    try {
      this.eventsGateway.emitToStore(order.storeId, 'loyalty.card_updated', {
        storeId: order.storeId,
        cardId: card.id,
        customerPhone: cleanPhone,
      });
      this.eventsGateway.emitToStore(order.storeId, 'loyalty.refresh', {
        storeId: order.storeId,
      });
    } catch (wsErr) {
      this.logger.error('[Loyalty] Erro ao emitir evento de fidelidade processada via socket', wsErr);
    }
  }

  /**
   * Resgate de recompensa / brinde (com aviso em tempo real pro dono da loja)
   */
  async redeemReward(customerPhone: string, payload?: { rewardType?: string; rewardTitle?: string; orderId?: string }) {
    const storeId = this.tenantContextService.getStoreId();
    if (!storeId) throw new BadRequestException('Store ID required');

    const cleanPhone = this.cleanPhone(customerPhone);
    const now = new Date();

    const { card, updated, redemption, rewardTitle, rewardType, program } =
      await this.prisma.$transaction(async (tx) => {
        const foundCard = await tx.loyaltyCard.findUnique({
          where: {
            storeId_customerPhone: {
              storeId,
              customerPhone: cleanPhone,
            },
          },
        });

        if (!foundCard) {
          throw new BadRequestException(
            'Cartão de fidelidade não encontrado para este telefone.',
          );
        }

        const program = await tx.loyaltyProgram.findUnique({
          where: { storeId },
        });
        if (!program || !program.isActive) {
          throw new BadRequestException(
            'Programa de fidelidade inativo nesta loja.',
          );
        }

        const isExpired =
          foundCard.status === 'EXPIRED' ||
          (foundCard.expiresAt && this.isDateExpired(foundCard.expiresAt));
        if (isExpired || foundCard.status === 'REDEEMED') {
          throw new BadRequestException(
            'Cartão de fidelidade expirado ou já resgatado.',
          );
        }

        const rTitle =
          payload?.rewardTitle || program.rewardText || 'Brinde Fidelidade';
        const rType = payload?.rewardType || program.type || 'FREE_PRODUCT';
        const isPointsDiscount = rType === 'POINTS_DISCOUNT';
        const isCashback = rType === 'CASHBACK';
        const stampsRequired = Math.max(1, Number(program.stampsRequired || 10));
        const minPoints = Math.max(
          1,
          Number((program as any)?.minPointsToRedeem || 1),
        );

        if (isPointsDiscount) {
          if (Number(foundCard.pointsBalance || 0) < minPoints) {
            throw new BadRequestException(
              `Saldo insuficiente para resgatar desconto. Mínimo necessário: ${minPoints} pontos.`,
            );
          }
        } else if (isCashback) {
          if (Number(foundCard.cashbackBalance || 0) <= 0) {
            throw new BadRequestException(
              'Cartão não possui saldo de cashback disponível para resgate.',
            );
          }
        } else if (rType === 'PROGRESSIVE_DISCOUNT') {
          if ((foundCard.currentStamps || 0) < 1) {
            throw new BadRequestException(
              'Cartão ainda não possui pedidos suficientes para desconto progressivo.',
            );
          }
        } else {
          if ((foundCard.currentStamps || 0) < stampsRequired) {
            throw new BadRequestException(
              `Cartão ainda não atingiu a meta de ${stampsRequired} selos para resgate.`,
            );
          }
        }

        let updatedCard = foundCard;
        if (rType !== 'PROGRESSIVE_DISCOUNT') {
          const postRedemptionData = this.buildPostRedemptionCardData(
            foundCard,
            program,
            rType,
            now,
          );
          const guard = await tx.loyaltyCard.updateMany({
            where: {
              id: foundCard.id,
              storeId,
              status: { notIn: ['REDEEMED', 'EXPIRED'] },
              ...(isPointsDiscount
                ? { pointsBalance: { gte: minPoints } }
                : isCashback
                  ? { cashbackBalance: { gt: 0 } }
                  : { currentStamps: foundCard.currentStamps }),
            },
            data: postRedemptionData,
          });
          if (guard.count === 0) {
            throw new BadRequestException(
              'Este benefício de fidelidade já foi resgatado ou não possui saldo suficiente.',
            );
          }
          updatedCard =
            (await tx.loyaltyCard.findUnique({ where: { id: foundCard.id } })) ||
            foundCard;
        }

        const createdRedemption = await tx.loyaltyRewardRedemption.create({
          data: {
            storeId,
            loyaltyCardId: foundCard.id,
            orderId: payload?.orderId || null,
            customerPhone: cleanPhone,
            customerName: foundCard.customerName,
            rewardType: rType,
            rewardTitle: rTitle,
            status:
              isPointsDiscount || isCashback ? 'DELIVERED' : 'PENDING_DELIVERY',
          },
        });

        if (isPointsDiscount) {
          await tx.loyaltyTransaction.create({
            data: {
              storeId,
              loyaltyCardId: foundCard.id,
              orderId: payload?.orderId || null,
              type: 'USE_POINTS',
              pointsAmount: foundCard.pointsBalance,
              description: `Desconto por pontos resgatado: ${rTitle}`,
            },
          });
        } else if (isCashback) {
          await tx.loyaltyTransaction.create({
            data: {
              storeId,
              loyaltyCardId: foundCard.id,
              orderId: payload?.orderId || null,
              type: 'USE_CASHBACK',
              cashbackAmount: foundCard.cashbackBalance,
              description: `Saldo de cashback resgatado: ${rTitle}`,
            },
          });
        } else if (rType === 'PROGRESSIVE_DISCOUNT') {
          await tx.loyaltyTransaction.create({
            data: {
              storeId,
              loyaltyCardId: foundCard.id,
              orderId: payload?.orderId || null,
              type: 'USE_DISCOUNT',
              stampsCount: foundCard.currentStamps,
              description: `Desconto progressivo aplicado: ${rTitle}`,
            },
          });
        } else {
          await tx.loyaltyTransaction.create({
            data: {
              storeId,
              loyaltyCardId: foundCard.id,
              orderId: payload?.orderId || null,
              type: 'REDEEM_REWARD',
              stampsCount: stampsRequired,
              description: `Recompensa resgatada: ${rTitle}`,
            },
          });
        }

        return {
          card: foundCard,
          updated: updatedCard,
          redemption: createdRedemption,
          rewardTitle: rTitle,
          rewardType: rType,
          program,
        };
      });

    // 🔔 NOTIFICAÇÃO EM TEMPO REAL VIA WEBSOCKET PARA O ADMIN
    try {
      this.eventsGateway.emitToStore(storeId, 'loyalty.reward_redeemed', {
        id: redemption.id,
        storeId,
        customerName: card.customerName || 'Cliente',
        customerPhone: cleanPhone,
        rewardTitle,
        rewardType,
        orderId: payload?.orderId,
        createdAt: redemption.createdAt,
      });
      this.logger.log(`[Loyalty] Alerta emitido para o lojista: resgate de brinde de ${cleanPhone}`);
    } catch (wsErr) {
      this.logger.error('[Loyalty] Erro ao emitir evento de resgate via socket', wsErr);
    }

    return {
      success: true,
      redemption,
      rewardText: rewardTitle,
      rewardCouponCode: program?.rewardCouponCode,
      rewardDiscount: program?.rewardDiscount,
      card: updated,
    };
  }

  /**
   * Reverte fidelidade quando um pedido é cancelado:
   * 1. Se o pedido usou um resgate (brinde, desconto de pontos ou cashback), cancela o resgate e devolve o saldo/selos ao cliente.
   * 2. Se o pedido pontuou selos/pontos/cashback, deduz a pontuação gerada por este pedido.
   */
  /** Loja do pedido, para mandar o evento só ao painel dela. */
  private async findOrderStoreId(orderId: string): Promise<string | null> {
    const order = await this.prisma.order.findUnique({ where: { id: orderId }, select: { storeId: true } });
    return order?.storeId ?? null;
  }

  async revertOrderLoyalty(orderId: string) {
    try {
      this.logger.log(`[Loyalty] Revertendo fidelidade do pedido cancelado: ${orderId}`);

      // 1. Verificar se houve resgate associado a este pedido
      const redemption = await this.prisma.loyaltyRewardRedemption.findFirst({
        where: {
          orderId,
          status: { in: ['PENDING_DELIVERY', 'DELIVERED'] },
        },
        include: {
          loyaltyCard: true,
        },
      });

      if (redemption && redemption.loyaltyCard) {
        const card = redemption.loyaltyCard;
        const program = await this.prisma.loyaltyProgram.findUnique({
          where: { storeId: redemption.storeId },
        });

        // Marca resgate como CANCELLED
        await this.prisma.loyaltyRewardRedemption.update({
          where: { id: redemption.id },
          data: { status: 'CANCELLED' },
        });

        // Reverte estado do cartão conforme o tipo de recompensa
        if (redemption.rewardType === 'POINTS_DISCOUNT') {
          // Busca a transação de USE_POINTS para saber exatamente quantos pontos foram usados
          const useTx = await this.prisma.loyaltyTransaction.findFirst({
            where: {
              loyaltyCardId: card.id,
              type: 'USE_POINTS',
            },
            orderBy: { createdAt: 'desc' },
          });

          const restoredPoints = useTx?.pointsAmount ? Number(useTx.pointsAmount) : 0;
          const newPointsBalance = Number(card.pointsBalance) + restoredPoints;

          // Se for HYBRID, também restaura os selos salvos na transação ou mantém o que o cliente tinha
          const stampsToRestore = (program?.type === 'HYBRID' && useTx?.stampsCount)
            ? Math.max(card.currentStamps, useTx.stampsCount)
            : card.currentStamps;

          await this.prisma.loyaltyCard.update({
            where: { id: card.id },
            data: {
              pointsBalance: newPointsBalance,
              currentStamps: stampsToRestore,
              status: 'ACTIVE',
              totalCompleted: Math.max(0, card.totalCompleted - 1),
            },
          });

          await this.prisma.loyaltyTransaction.create({
            data: {
              storeId: redemption.storeId,
              loyaltyCardId: card.id,
              orderId,
              type: 'REFUND_REWARD',
              pointsAmount: restoredPoints,
              stampsCount: stampsToRestore > card.currentStamps ? stampsToRestore - card.currentStamps : 0,
              description: `Estorno de pontos por cancelamento do Pedido #${orderId.slice(-6).toUpperCase()}`,
            },
          });
        } else if (redemption.rewardType === 'CASHBACK') {
          const useTx = await this.prisma.loyaltyTransaction.findFirst({
            where: {
              loyaltyCardId: card.id,
              type: 'USE_CASHBACK',
            },
            orderBy: { createdAt: 'desc' },
          });

          const restoredCashback = useTx?.cashbackAmount ? Number(useTx.cashbackAmount) : 0;
          const newCashbackBalance = Number(card.cashbackBalance) + restoredCashback;

          await this.prisma.loyaltyCard.update({
            where: { id: card.id },
            data: {
              cashbackBalance: newCashbackBalance,
              status: 'ACTIVE',
              totalCompleted: Math.max(0, card.totalCompleted - 1),
            },
          });

          await this.prisma.loyaltyTransaction.create({
            data: {
              storeId: redemption.storeId,
              loyaltyCardId: card.id,
              orderId,
              type: 'REFUND_REWARD',
              cashbackAmount: restoredCashback,
              description: `Estorno de cashback por cancelamento do Pedido #${orderId.slice(-6).toUpperCase()}`,
            },
          });
        } else if (redemption.rewardType === 'PROGRESSIVE_DISCOUNT') {
          // Desconto progressivo é acumulativo (não subtraiu nem zerou pedidos na aplicação do desconto).
          // Apenas registra o cancelamento do benefício para histórico
          await this.prisma.loyaltyTransaction.create({
            data: {
              storeId: redemption.storeId,
              loyaltyCardId: card.id,
              orderId,
              type: 'REFUND_REWARD',
              stampsCount: 0,
              description: `Estorno de desconto progressivo por cancelamento do Pedido #${orderId.slice(-6).toUpperCase()}`,
            },
          });
        } else {
          // FREE_PRODUCT / Brinde / Selos
          // Busca a quantidade exata de selos que foram usados no momento do resgate
          const redeemTx = await this.prisma.loyaltyTransaction.findFirst({
            where: {
              loyaltyCardId: card.id,
              type: 'REDEEM_REWARD',
            },
            orderBy: { createdAt: 'desc' },
          });

          const stampsToRestore = redeemTx?.stampsCount || program?.stampsRequired || 10;
          await this.prisma.loyaltyCard.update({
            where: { id: card.id },
            data: {
              currentStamps: stampsToRestore,
              status: stampsToRestore >= (program?.stampsRequired || 10) ? 'COMPLETED' : 'ACTIVE',
              totalCompleted: Math.max(0, card.totalCompleted - 1),
              expiresAt: card.expiresAt || this.calculateExpirationDate(program?.validityDays || 30, new Date()),
            },
          });

          await this.prisma.loyaltyTransaction.create({
            data: {
              storeId: redemption.storeId,
              loyaltyCardId: card.id,
              orderId,
              type: 'REFUND_REWARD',
              stampsCount: stampsToRestore,
              description: `Estorno de recompensa por cancelamento do Pedido #${orderId.slice(-6).toUpperCase()}`,
            },
          });
        }

        this.eventsGateway.emitToStore(redemption.storeId, 'loyalty.card_updated', {
          storeId: redemption.storeId,
          cardId: card.id,
          customerPhone: card.customerPhone,
        });
      }

      // 2. Verificar se o pedido pontuou no cartão do cliente e estornar esses pontos/selos
      const earnTransactions = await this.prisma.loyaltyTransaction.findMany({
        where: {
          orderId,
          type: { in: ['EARN_STAMP', 'EARN_POINTS', 'EARN_CASHBACK'] },
        },
      });

      for (const earnTx of earnTransactions) {
        const card = await this.prisma.loyaltyCard.findUnique({
          where: { id: earnTx.loyaltyCardId },
        });

        if (!card) continue;

        const newStamps = Math.max(0, card.currentStamps - (earnTx.stampsCount || 0));
        const newPoints = Math.max(0, Number(card.pointsBalance) - Number(earnTx.pointsAmount || 0));
        const newCashback = Math.max(0, Number(card.cashbackBalance) - Number(earnTx.cashbackAmount || 0));

        await this.prisma.loyaltyCard.update({
          where: { id: card.id },
          data: {
            currentStamps: newStamps,
            pointsBalance: newPoints,
            cashbackBalance: newCashback,
            status: newStamps === 0 && card.status === 'COMPLETED' ? 'ACTIVE' : card.status,
          },
        });

        await this.prisma.loyaltyTransaction.create({
          data: {
            storeId: earnTx.storeId,
            loyaltyCardId: card.id,
            orderId,
            type: 'MANUAL_ADJUST',
            stampsCount: -(earnTx.stampsCount || 0),
            pointsAmount: earnTx.pointsAmount ? -Number(earnTx.pointsAmount) : undefined,
            cashbackAmount: earnTx.cashbackAmount ? -Number(earnTx.cashbackAmount) : undefined,
            description: `Estorno de pontuação por pedido pendente/cancelado #${orderId.slice(-6).toUpperCase()}`,
          },
        });

        // Remove a transação EARN original deste pedido para que não fique duplicada caso ele seja concluído novamente
        await this.prisma.loyaltyTransaction.delete({
          where: { id: earnTx.id },
        });

        this.eventsGateway.emitToStore(earnTx.storeId, 'loyalty.card_updated', {
          storeId: earnTx.storeId,
          cardId: card.id,
          customerPhone: card.customerPhone,
        });
      }

      // Avisa só o painel da loja do pedido
      this.eventsGateway.emitToStore(await this.findOrderStoreId(orderId), 'loyalty.refresh', { orderId });
    } catch (err) {
      this.logger.error(`[Loyalty] Erro ao reverter fidelidade do pedido ${orderId}:`, err);
    }
  }

  /**
   * Marcar brinde como entregue pelo admin
   */
  async markRedemptionDelivered(id: string) {
    const storeId = this.tenantContextService.getStoreId();
    if (!storeId) throw new Error('Store ID required');

    const updated = await this.prisma.loyaltyRewardRedemption.update({
      where: { id },
      data: {
        status: 'DELIVERED',
        deliveredAt: new Date(),
      },
    });

    try {
      this.eventsGateway.emitToStore(storeId, 'loyalty.refresh', { storeId, redemptionId: id });
      this.eventsGateway.emitToStore(storeId, 'loyalty.reward_delivered', { storeId, redemptionId: id });
    } catch (wsErr) {
      this.logger.error('[Loyalty] Erro ao emitir evento de brinde entregue via socket', wsErr);
    }

    return updated;
  }

  /**
   * Marcar brinde como entregue automaticamente quando o pedido for concluído/entregue
   */
  async markRedemptionDeliveredByOrderId(orderId: string) {
    try {
      const res = await this.prisma.loyaltyRewardRedemption.updateMany({
        where: {
          orderId,
          status: 'PENDING_DELIVERY',
        },
        data: {
          status: 'DELIVERED',
          deliveredAt: new Date(),
        },
      });

      if (res.count > 0) {
        const storeId = await this.findOrderStoreId(orderId);
        this.eventsGateway.emitToStore(storeId, 'loyalty.refresh', { orderId });
        this.eventsGateway.emitToStore(storeId, 'loyalty.reward_delivered', { orderId });
      }
    } catch (err) {
      this.logger.error(`[Loyalty] Erro ao marcar brinde como entregue para pedido ${orderId}:`, err);
    }
  }

  /**
   * Listar resgates de brindes (para a aba de pendentes no Admin)
   */
  async listRedemptions(status?: string) {
    const storeId = this.tenantContextService.getStoreId();
    if (!storeId) return [];

    return this.prisma.loyaltyRewardRedemption.findMany({
      where: {
        storeId,
        ...(status && status !== 'ALL' ? { status } : {}),
      },
      orderBy: { createdAt: 'desc' },
      include: {
        order: {
          select: {
            orderNumber: true,
            totalOrder: true,
            status: true,
          },
        },
      },
    });
  }

  /**
   * Ajuste manual de selos pelo painel Admin
   */
  async manualAdjust(dto: ManualAdjustStampDto) {
    const storeId = this.tenantContextService.getStoreId();
    if (!storeId) throw new Error('Store ID required');

    const cleanPhone = this.cleanPhone(dto.customerPhone);
    const program = await this.getProgram();

    let card = await this.prisma.loyaltyCard.findUnique({
      where: {
        storeId_customerPhone: {
          storeId,
          customerPhone: cleanPhone,
        },
      },
    });

    const now = new Date();
    const newExpiresAt = this.calculateExpirationDate(program?.validityDays || 30, now);

    if (!card) {
      const newStamps = Math.max(0, dto.stampsCount);
      const isCompleted = newStamps >= (program?.stampsRequired || 10);

      card = await this.prisma.loyaltyCard.create({
        data: {
          storeId,
          customerPhone: cleanPhone,
          customerName: dto.customerName,
          currentStamps: newStamps,
          totalCompleted: 0,
          startedAt: now,
          expiresAt: newExpiresAt,
          status: isCompleted ? 'COMPLETED' : 'ACTIVE',
        },
      });
    } else {
      const newStamps = Math.max(0, card.currentStamps + dto.stampsCount);
      const isCompleted = newStamps >= (program?.stampsRequired || 10);

      card = await this.prisma.loyaltyCard.update({
        where: { id: card.id },
        data: {
          currentStamps: newStamps,
          customerName: dto.customerName || card.customerName,
          status: isCompleted ? 'COMPLETED' : 'ACTIVE',
          startedAt: card.startedAt || now,
          expiresAt: card.expiresAt || newExpiresAt,
        },
      });
    }

    await this.prisma.loyaltyTransaction.create({
      data: {
        storeId,
        loyaltyCardId: card.id,
        type: 'MANUAL_ADJUST',
        stampsCount: dto.stampsCount,
        description: dto.reason || 'Ajuste manual de selos realizado pelo administrador',
      },
    });

    try {
      this.eventsGateway.emitToStore(storeId, 'loyalty.card_updated', {
        storeId,
        cardId: card.id,
        customerPhone: cleanPhone,
      });
      this.eventsGateway.emitToStore(storeId, 'loyalty.refresh', { storeId });
    } catch (wsErr) {
      this.logger.error('[Loyalty] Erro ao emitir evento de ajuste de selos via socket', wsErr);
    }

    return card;
  }

  /**
   * Listagem de cartões de fidelidade para o painel Admin
   */
  async listCards(query?: {
    search?: string;
    status?: string;
    page?: number;
    limit?: number;
    sortBy?: string;
    sortOrder?: 'asc' | 'desc';
    filterType?: string;
  }) {
    const storeId = this.tenantContextService.getStoreId();
    if (!storeId) return { data: [], total: 0, page: 1, limit: 20, program: null };

    const page = Number(query?.page) || 1;
    const limit = Number(query?.limit) || 20;
    const skip = (page - 1) * limit;

    const program = await this.getProgram();

    const andConditions: any[] = [{ storeId }];

    if (query?.status && query.status !== 'ALL') {
      andConditions.push({ status: query.status });
    }

    if (query?.filterType && query.filterType !== 'ALL') {
      switch (query.filterType) {
        case 'WITH_POINTS':
          andConditions.push({ pointsBalance: { gt: 0 } });
          break;
        case 'WITH_STAMPS':
          andConditions.push({ currentStamps: { gt: 0 } });
          break;
        case 'WITH_CASHBACK':
          andConditions.push({ cashbackBalance: { gt: 0 } });
          break;
        case 'WITH_BALANCE':
          andConditions.push({
            OR: [
              { pointsBalance: { gt: 0 } },
              { currentStamps: { gt: 0 } },
              { cashbackBalance: { gt: 0 } },
            ],
          });
          break;
        case 'READY_REWARD': {
          const reqStamps = program?.stampsRequired || 10;
          andConditions.push({
            OR: [
              { status: 'COMPLETED' },
              { currentStamps: { gte: reqStamps } },
            ],
          });
          break;
        }
        case 'EXPIRING_SOON': {
          const now = new Date();
          const in7Days = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
          andConditions.push({
            status: 'ACTIVE',
            expiresAt: { gte: now, lte: in7Days },
          });
          break;
        }
      }
    }

    if (query?.search) {
      const s = query.search.trim();
      const numOnly = s.replace(/\D/g, '');
      andConditions.push({
        OR: [
          { customerName: { contains: s, mode: 'insensitive' } },
          ...(numOnly ? [{ customerPhone: { contains: numOnly } }] : [{ customerPhone: { contains: s } }]),
        ],
      });
    }

    const where = { AND: andConditions };

    const allowedSortFields = [
      'pointsBalance',
      'currentStamps',
      'cashbackBalance',
      'totalCompleted',
      'customerName',
      'expiresAt',
      'updatedAt',
      'createdAt',
    ];

    const sortField = query?.sortBy && allowedSortFields.includes(query.sortBy)
      ? query.sortBy
      : 'updatedAt';
    const sortOrder = query?.sortOrder === 'asc' ? 'asc' : 'desc';

    const orderBy: any = { [sortField]: sortOrder };

    const now = new Date();
    const in7Days = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const reqStamps = program?.stampsRequired || 10;

    const [
      total,
      data,
      pendingRedemptionsCount,
      stats,
      readyToRedeemCount,
      expiringSoonCount,
    ] = await Promise.all([
      this.prisma.loyaltyCard.count({ where }),
      this.prisma.loyaltyCard.findMany({
        where,
        orderBy,
        skip,
        take: limit,
        include: {
          transactions: {
            orderBy: { createdAt: 'desc' },
            take: 5,
          },
          redemptions: {
            orderBy: { createdAt: 'desc' },
          },
        },
      }),
      this.prisma.loyaltyRewardRedemption.count({
        where: { storeId, status: 'PENDING_DELIVERY' },
      }),
      this.prisma.loyaltyCard.aggregate({
        where: { storeId },
        _count: { id: true },
        _sum: {
          pointsBalance: true,
          cashbackBalance: true,
          currentStamps: true,
        },
        _max: {
          pointsBalance: true,
          currentStamps: true,
          cashbackBalance: true,
        },
      }),
      this.prisma.loyaltyCard.count({
        where: {
          storeId,
          OR: [{ status: 'COMPLETED' }, { currentStamps: { gte: reqStamps } }],
        },
      }),
      this.prisma.loyaltyCard.count({
        where: {
          storeId,
          status: 'ACTIVE',
          expiresAt: { gte: now, lte: in7Days },
        },
      }),
    ]);

    // Conta resgates reais (não cancelados) da tabela LoyaltyRewardRedemption, sem fallback para totalCompleted antigo inflado
    const enrichedData = data.map((card) => {
      const realRedemptionsCount = Array.isArray(card.redemptions)
        ? card.redemptions.filter((r) => r.status !== 'CANCELLED').length
        : 0;
      return {
        ...card,
        totalCompleted: realRedemptionsCount,
      };
    });

    const summary = {
      totalCards: stats._count.id || 0,
      totalPointsInCirculation: Number(stats._sum.pointsBalance || 0),
      totalCashbackInCirculation: Number(stats._sum.cashbackBalance || 0),
      maxPoints: Number(stats._max.pointsBalance || 0),
      maxStamps: stats._max.currentStamps || 0,
      maxCashback: Number(stats._max.cashbackBalance || 0),
      readyToRedeemCount,
      expiringSoonCount,
    };

    return {
      data: enrichedData,
      total,
      page,
      limit,
      program,
      pendingRedemptionsCount,
      summary,
    };
  }

  buildPostRedemptionCardData(
    card: { currentStamps: number },
    program: { stampsRequired?: number | null; validityDays?: number | null } | null | undefined,
    rewardType: string,
    now: Date = new Date(),
  ) {
    const isPointsOrCashback =
      rewardType === 'POINTS_DISCOUNT' || rewardType === 'CASHBACK';
    const stampsRequired = Math.max(1, Number(program?.stampsRequired || 10));
    const remainingStamps = isPointsOrCashback
      ? 0
      : Math.max(0, (card.currentStamps || 0) - stampsRequired);

    if (remainingStamps > 0) {
      const validityDays = Number(program?.validityDays || 0);
      return {
        currentStamps: remainingStamps,
        status: remainingStamps >= stampsRequired ? 'COMPLETED' : 'ACTIVE',
        pointsBalance: 0,
        cashbackBalance: 0,
        totalCompleted: { increment: 1 },
        startedAt: now,
        expiresAt:
          validityDays > 0 ? this.calculateExpirationDate(validityDays, now) : null,
      };
    }

    return {
      status: 'REDEEMED',
      currentStamps: 0,
      pointsBalance: 0,
      cashbackBalance: 0,
      totalCompleted: { increment: 1 },
      startedAt: null,
      expiresAt: null,
    };
  }

  /**
   * Concede brinde diretamente pelo painel admin (REDEEM desconta meta levando sobra; COURTESY não desconta selos).
   */
  async grantReward(cardId: string, dto: GrantLoyaltyRewardDto) {
    const storeId = this.tenantContextService.getStoreId();
    if (!storeId) throw new BadRequestException('Store ID required');

    const mode = dto?.mode || 'REDEEM';
    const notes = dto?.notes?.trim() || null;
    const now = new Date();

    const result = await this.prisma.$transaction(async (tx) => {
      const card = await tx.loyaltyCard.findFirst({
        where: { id: cardId, storeId },
      });
      if (!card) {
        throw new NotFoundException('Cartão de fidelidade não encontrado.');
      }

      const program = await tx.loyaltyProgram.findUnique({
        where: { storeId },
      });
      const rewardType = program?.type || 'FREE_PRODUCT';
      const rewardTitle = program?.rewardText || 'Brinde Fidelidade';
      const stampsRequired = Math.max(1, Number(program?.stampsRequired || 10));

      let updatedCard = card;

      if (mode === 'REDEEM') {
        const isPointsDiscount = rewardType === 'POINTS_DISCOUNT';
        const isCashback = rewardType === 'CASHBACK';

        if (isPointsDiscount) {
          const minPoints = Number((program as any)?.minPointsToRedeem || 1);
          if (Number(card.pointsBalance || 0) < minPoints) {
            throw new BadRequestException(
              `Saldo insuficiente para resgate. Mínimo necessário: ${minPoints} pontos.`,
            );
          }
        } else if (isCashback) {
          if (Number(card.cashbackBalance || 0) <= 0) {
            throw new BadRequestException(
              'Cartão não possui saldo de cashback disponível para resgate.',
            );
          }
        } else if (rewardType !== 'PROGRESSIVE_DISCOUNT') {
          if ((card.currentStamps || 0) < stampsRequired) {
            throw new BadRequestException(
              `Cartão ainda não atingiu a meta de ${stampsRequired} selos para resgate.`,
            );
          }
        }

        if (rewardType !== 'PROGRESSIVE_DISCOUNT') {
          const minPoints = Math.max(
            1,
            Number((program as any)?.minPointsToRedeem || 1),
          );
          const postData = this.buildPostRedemptionCardData(
            card,
            program,
            rewardType,
            now,
          );
          const guard = await tx.loyaltyCard.updateMany({
            where: {
              id: card.id,
              storeId,
              status: { notIn: ['REDEEMED', 'EXPIRED'] },
              ...(isPointsDiscount
                ? { pointsBalance: { gte: minPoints } }
                : isCashback
                  ? { cashbackBalance: { gt: 0 } }
                  : { currentStamps: card.currentStamps }),
            },
            data: postData,
          });
          if (guard.count === 0) {
            throw new BadRequestException(
              'Não foi possível concluir o resgate: saldo ou meta insuficientes.',
            );
          }
          updatedCard =
            (await tx.loyaltyCard.findUnique({ where: { id: card.id } })) || card;
        }

        const redemption = await tx.loyaltyRewardRedemption.create({
          data: {
            storeId,
            loyaltyCardId: card.id,
            orderId: null,
            customerPhone: card.customerPhone,
            customerName: card.customerName,
            rewardType,
            rewardTitle,
            status: 'DELIVERED',
            deliveredAt: now,
            notes,
          },
        });

        await tx.loyaltyTransaction.create({
          data: {
            storeId,
            loyaltyCardId: card.id,
            orderId: null,
            type: 'REDEEM_REWARD',
            stampsCount:
              isPointsDiscount || isCashback ? 0 : stampsRequired,
            pointsAmount: isPointsDiscount ? Number(card.pointsBalance || 0) : 0,
            cashbackAmount: isCashback ? Number(card.cashbackBalance || 0) : 0,
            description: notes
              ? `Brinde resgatado pelo admin: ${rewardTitle} (${notes})`
              : `Brinde resgatado pelo admin: ${rewardTitle}`,
          },
        });

        return { card: updatedCard, redemption };
      }

      // mode === 'COURTESY': não desconta selos nem altera progresso do ciclo
      const courtesyNotes = notes || 'Brinde cortesia entregue pelo admin';
      const redemption = await tx.loyaltyRewardRedemption.create({
        data: {
          storeId,
          loyaltyCardId: card.id,
          orderId: null,
          customerPhone: card.customerPhone,
          customerName: card.customerName,
          rewardType,
          rewardTitle,
          status: 'DELIVERED',
          deliveredAt: now,
          notes: courtesyNotes,
        },
      });

      await tx.loyaltyTransaction.create({
        data: {
          storeId,
          loyaltyCardId: card.id,
          orderId: null,
          type: 'COURTESY_REWARD',
          stampsCount: 0,
          description: `Brinde cortesia concedido pelo admin: ${courtesyNotes}`,
        },
      });

      return { card: updatedCard, redemption };
    });

    try {
      this.eventsGateway.emitToStore(storeId, 'loyalty.refresh', { storeId });
    } catch (wsErr) {
      this.logger.error('[Loyalty] Erro ao emitir loyalty.refresh após grantReward', wsErr);
    }

    return result;
  }
}
