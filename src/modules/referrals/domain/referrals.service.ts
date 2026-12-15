import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TenantContextService } from '../../tenant/tenant-context.service';
import { UpdateReferralProgramDto } from '../application/dto/update-referral-program.dto';
import {
  buildExactPhoneVariants,
  computeReferredDiscount,
  generateShortReferralCode,
  normalizeAddressKey,
  round2,
} from './referral-rules';

export interface ValidatedReferralCheckout {
  referralCodeId: string;
  code: string;
  referrerPhone: string;
  discountAmount: number;
  referrerRewardAmount: number;
}

export interface ReservedReferralCredit {
  referralCodeId: string;
  transactionId: string;
  amountUsed: number;
}

@Injectable()
export class ReferralsService {
  private readonly logger = new Logger(ReferralsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContextService: TenantContextService,
  ) {}

  private requireStoreId(storeIdOverride?: string | null): string {
    const storeId = storeIdOverride || this.tenantContextService.getStoreId();
    if (!storeId) {
      throw new BadRequestException('Loja não identificada.');
    }
    return storeId;
  }

  private cleanPhone(phone?: string | null): string {
    return (phone || '').replace(/\D/g, '');
  }

  async getProgram(storeIdOverride?: string | null) {
    const storeId = this.requireStoreId(storeIdOverride);
    let program = await this.prisma.referralProgram.findUnique({
      where: { storeId },
    });

    if (!program) {
      program = await this.prisma.referralProgram.create({
        data: {
          storeId,
          isActive: false,
          referredDiscountType: 'FIXED',
          referredDiscountValue: 10.0,
          referrerRewardValue: 10.0,
          minOrderValue: 0.0,
          maxRewardsPerMonth: 20,
        },
      });
    }
    return program;
  }

  async updateProgram(dto: UpdateReferralProgramDto) {
    const storeId = this.requireStoreId();
    if (
      dto.referredDiscountType === 'PERCENT' &&
      dto.referredDiscountValue !== undefined &&
      dto.referredDiscountValue > 100
    ) {
      throw new BadRequestException(
        'Desconto percentual não pode ultrapassar 100%.',
      );
    }

    return this.prisma.referralProgram.upsert({
      where: { storeId },
      create: {
        storeId,
        isActive: dto.isActive ?? false,
        referredDiscountType: dto.referredDiscountType ?? 'FIXED',
        referredDiscountValue: dto.referredDiscountValue ?? 10.0,
        referrerRewardValue: dto.referrerRewardValue ?? 10.0,
        minOrderValue: dto.minOrderValue ?? 0.0,
        maxRewardsPerMonth: dto.maxRewardsPerMonth ?? 20,
      },
      update: {
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        ...(dto.referredDiscountType !== undefined
          ? { referredDiscountType: dto.referredDiscountType }
          : {}),
        ...(dto.referredDiscountValue !== undefined
          ? { referredDiscountValue: dto.referredDiscountValue }
          : {}),
        ...(dto.referrerRewardValue !== undefined
          ? { referrerRewardValue: dto.referrerRewardValue }
          : {}),
        ...(dto.minOrderValue !== undefined
          ? { minOrderValue: dto.minOrderValue }
          : {}),
        ...(dto.maxRewardsPerMonth !== undefined
          ? { maxRewardsPerMonth: dto.maxRewardsPerMonth }
          : {}),
      },
    });
  }

  async getPublicProgram() {
    const storeId = this.tenantContextService.getStoreId();
    if (!storeId) {
      return {
        isActive: false,
        referredDiscountType: 'FIXED',
        referredDiscountValue: 0,
        referrerRewardValue: 0,
        minOrderValue: 0,
        maxRewardsPerMonth: 0,
      };
    }

    const program = await this.prisma.referralProgram.findUnique({
      where: { storeId },
    });
    if (!program || !program.isActive) {
      return {
        isActive: false,
        referredDiscountType: 'FIXED',
        referredDiscountValue: 0,
        referrerRewardValue: 0,
        minOrderValue: 0,
        maxRewardsPerMonth: 0,
      };
    }

    return {
      isActive: true,
      referredDiscountType: program.referredDiscountType,
      referredDiscountValue: Number(program.referredDiscountValue || 0),
      referrerRewardValue: Number(program.referrerRewardValue || 0),
      minOrderValue: Number(program.minOrderValue || 0),
      maxRewardsPerMonth: program.maxRewardsPerMonth,
    };
  }

  private async findCodeByPhone(storeId: string, phone: string) {
    const variants = buildExactPhoneVariants(phone);
    if (variants.length === 0) return null;
    const clean = this.cleanPhone(phone);

    const exact = await this.prisma.referralCode.findUnique({
      where: { storeId_customerPhone: { storeId, customerPhone: clean } },
    });
    if (exact) return exact;

    return this.prisma.referralCode.findFirst({
      where: { storeId, customerPhone: { in: variants } },
    });
  }

  /**
   * Cria o código de indicação do telefone de forma idempotente.
   * Se outra requisição simultânea já criou o código desse telefone (P2002 em
   * storeId+customerPhone), devolve o existente; se o código sorteado colidir
   * (P2002 em storeId+code), sorteia outro.
   */
  private async createCodeSafely(
    storeId: string,
    phone: string,
    customerId: string | null,
  ) {
    const clean = this.cleanPhone(phone);
    for (let attempt = 0; attempt < 8; attempt++) {
      const code = generateShortReferralCode(6);
      const taken = await this.prisma.referralCode.findUnique({
        where: { storeId_code: { storeId, code } },
        select: { id: true },
      });
      if (taken) continue;

      try {
        return await this.prisma.referralCode.create({
          data: { storeId, code, customerPhone: clean, customerId },
        });
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        ) {
          const existing = await this.findCodeByPhone(storeId, phone);
          if (existing) return existing;
          continue; // colisão do código sorteado: tenta outro
        }
        throw error;
      }
    }
    const existing = await this.findCodeByPhone(storeId, phone);
    if (existing) return existing;
    throw new BadRequestException(
      'Não foi possível gerar o código de indicação. Tente novamente.',
    );
  }

  private getStartOfCurrentMonth(): Date {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
  }

  /**
   * Validação pública de código de indicação (sem vazar PII do indicador).
   */
  async validatePublicCode(code?: string, phone?: string) {
    const storeId = this.tenantContextService.getStoreId();
    const normalizedCode = (code || '').trim().toUpperCase();
    if (!storeId || !normalizedCode) {
      return { valid: false, reason: 'Código de indicação inválido.' };
    }

    const program = await this.prisma.referralProgram.findUnique({
      where: { storeId },
    });
    if (!program || !program.isActive) {
      return {
        valid: false,
        reason: 'Programa de indicação inativo nesta loja.',
      };
    }

    const referralCode = await this.prisma.referralCode.findUnique({
      where: { storeId_code: { storeId, code: normalizedCode } },
    });
    if (!referralCode) {
      return { valid: false, reason: 'Código de indicação não encontrado.' };
    }

    if (program.maxRewardsPerMonth > 0) {
      const monthCount = await this.prisma.referral.count({
        where: {
          storeId,
          referralCodeId: referralCode.id,
          status: { in: ['PENDING', 'REWARDED'] },
          createdAt: { gte: this.getStartOfCurrentMonth() },
        },
      });
      if (monthCount >= program.maxRewardsPerMonth) {
        return {
          valid: false,
          reason: 'Este código atingiu o limite mensal de indicações.',
        };
      }
    }

    const phoneVariants = buildExactPhoneVariants(phone);
    if (phoneVariants.length > 0) {
      const referrerVariants = buildExactPhoneVariants(
        referralCode.customerPhone,
      );
      if (referrerVariants.some((v) => phoneVariants.includes(v))) {
        return {
          valid: false,
          reason: 'Você não pode usar o próprio código de indicação.',
        };
      }

      const [previousOrders, previousReferrals] = await Promise.all([
        this.prisma.order.count({
          where: {
            storeId,
            customerPhone: { in: phoneVariants },
            status: { not: 'CANCELLED' },
          },
        }),
        this.prisma.referral.count({
          where: {
            storeId,
            referredPhone: { in: phoneVariants },
            status: { not: 'CANCELLED' },
          },
        }),
      ]);

      if (previousOrders > 0 || previousReferrals > 0) {
        return {
          valid: false,
          reason: 'Desconto de indicação válido apenas para a 1ª compra.',
        };
      }
    }

    return {
      valid: true,
      code: referralCode.code,
      discountType: program.referredDiscountType,
      discountValue: Number(program.referredDiscountValue || 0),
      minOrderValue: Number(program.minOrderValue || 0),
    };
  }

  /**
   * Gera ou retorna o código/saldo do cliente para compartilhar (sem PII).
   * Exige >=10 dígitos (com DDD) e ao menos 1 pedido não cancelado na loja.
   */
  async getOrCreateMyLink(phone: string) {
    const storeId = this.requireStoreId();
    const variants = buildExactPhoneVariants(phone);
    if (variants.length === 0) {
      throw new BadRequestException(
        'Informe um telefone válido com DDD (mínimo 10 dígitos).',
      );
    }

    const program = await this.prisma.referralProgram.findUnique({
      where: { storeId },
    });
    if (!program || !program.isActive) {
      return {
        eligible: false,
        reason: 'Programa de indicação inativo nesta loja.',
      };
    }

    let referralCode = await this.findCodeByPhone(storeId, phone);

    if (!referralCode) {
      const orderCount = await this.prisma.order.count({
        where: {
          storeId,
          customerPhone: { in: variants },
          status: { not: 'CANCELLED' },
        },
      });
      if (orderCount === 0) {
        return {
          eligible: false,
          reason:
            'Faça ao menos 1 pedido na loja para liberar seu link de indicação.',
        };
      }

      const customer = await this.prisma.customer.findFirst({
        where: { storeId, phone: { in: variants } },
        select: { id: true },
      });

      referralCode = await this.createCodeSafely(
        storeId,
        phone,
        customer?.id ?? null,
      );
    }

    return {
      eligible: true,
      code: referralCode.code,
      creditBalance: Number(referralCode.creditBalance || 0),
      totalReferrals: referralCode.totalReferrals || 0,
      totalEarned: Number(referralCode.totalEarned || 0),
    };
  }

  /**
   * Validação antifraude completa no checkout para desconto de 1ª compra.
   */
  async validateFirstOrderReferral(input: {
    storeId: string;
    code: string;
    customerPhone?: string | null;
    street?: string | null;
    number?: string | null;
    itemsTotal: number;
  }): Promise<ValidatedReferralCheckout> {
    const normalizedCode = (input.code || '').trim().toUpperCase();
    if (!normalizedCode) {
      throw new BadRequestException('Código de indicação inválido.');
    }

    const program = await this.prisma.referralProgram.findUnique({
      where: { storeId: input.storeId },
    });
    if (!program || !program.isActive) {
      throw new BadRequestException(
        'Programa de indicação não está ativo nesta loja.',
      );
    }

    const referralCode = await this.prisma.referralCode.findUnique({
      where: {
        storeId_code: { storeId: input.storeId, code: normalizedCode },
      },
    });
    if (!referralCode) {
      throw new BadRequestException('Código de indicação não encontrado.');
    }

    const referredVariants = buildExactPhoneVariants(input.customerPhone);
    if (referredVariants.length === 0) {
      throw new BadRequestException(
        'Informe um telefone válido com DDD para usar código de indicação.',
      );
    }

    // 1. Bloqueio de autoindicação por telefone
    const referrerVariants = buildExactPhoneVariants(
      referralCode.customerPhone,
    );
    if (referrerVariants.some((v) => referredVariants.includes(v))) {
      throw new BadRequestException(
        'Autoindicação não permitida com o mesmo telefone.',
      );
    }

    // 2. Bloqueio de autoindicação por endereço (rua + número normalizados)
    const orderAddrKey = normalizeAddressKey(input.street, input.number);
    if (orderAddrKey) {
      const [referrerOrders, referrerCustomer] = await Promise.all([
        this.prisma.order.findMany({
          where: {
            storeId: input.storeId,
            customerPhone: { in: referrerVariants },
          },
          select: { street: true, number: true },
          take: 20,
        }),
        this.prisma.customer.findFirst({
          where: {
            storeId: input.storeId,
            phone: { in: referrerVariants },
          },
          include: { addresses: { select: { street: true, number: true } } },
        }),
      ]);

      const referrerAddrKeys = new Set<string>();
      for (const o of referrerOrders) {
        const k = normalizeAddressKey(o.street, o.number);
        if (k) referrerAddrKeys.add(k);
      }
      for (const a of referrerCustomer?.addresses || []) {
        const k = normalizeAddressKey(a.street, a.number);
        if (k) referrerAddrKeys.add(k);
      }

      if (referrerAddrKeys.has(orderAddrKey)) {
        throw new BadRequestException(
          'Autoindicação não permitida para o mesmo endereço.',
        );
      }
    }

    // 3. Exige 1ª compra real (0 pedidos não cancelados e 0 indicações ativas)
    const [previousOrders, previousReferrals] = await Promise.all([
      this.prisma.order.count({
        where: {
          storeId: input.storeId,
          customerPhone: { in: referredVariants },
          status: { not: 'CANCELLED' },
        },
      }),
      this.prisma.referral.count({
        where: {
          storeId: input.storeId,
          referredPhone: { in: referredVariants },
          status: { not: 'CANCELLED' },
        },
      }),
    ]);

    if (previousOrders > 0 || previousReferrals > 0) {
      throw new BadRequestException(
        'O desconto de indicação é válido apenas para a 1ª compra na loja.',
      );
    }

    // 4. Pedido mínimo
    const minOrderValue = Number(program.minOrderValue || 0);
    if (input.itemsTotal < minOrderValue) {
      throw new BadRequestException(
        `Pedido mínimo de R$ ${minOrderValue.toFixed(2).replace('.', ',')} para usar código de indicação.`,
      );
    }

    // 5. Limite mensal de indicações premiadas por código
    if (program.maxRewardsPerMonth > 0) {
      const monthCount = await this.prisma.referral.count({
        where: {
          storeId: input.storeId,
          referralCodeId: referralCode.id,
          status: { in: ['PENDING', 'REWARDED'] },
          createdAt: { gte: this.getStartOfCurrentMonth() },
        },
      });
      if (monthCount >= program.maxRewardsPerMonth) {
        throw new BadRequestException(
          'Este código atingiu o limite mensal de indicações.',
        );
      }
    }

    const discountAmount = computeReferredDiscount({
      itemsTotal: input.itemsTotal,
      discountType: program.referredDiscountType,
      discountValue: program.referredDiscountValue,
      minOrderValue,
    });

    if (discountAmount <= 0) {
      throw new BadRequestException('Desconto de indicação indisponível.');
    }

    return {
      referralCodeId: referralCode.id,
      code: referralCode.code,
      referrerPhone: referralCode.customerPhone,
      discountAmount,
      referrerRewardAmount: round2(Number(program.referrerRewardValue || 0)),
    };
  }

  /**
   * Reserva e debita saldo de indicação ATOMICAMENTE antes de gravar o pedido.
   * Protege contra gasto duplo concorrente com updateMany condicional (creditBalance >= amount).
   */
  async reserveReferralCredit(input: {
    storeId: string;
    customerPhone: string;
    maxUsableAmount: number;
    requestedAmount?: number;
  }): Promise<ReservedReferralCredit | null> {
    const variants = buildExactPhoneVariants(input.customerPhone);
    const maxUsable = round2(Math.max(0, input.maxUsableAmount));
    if (variants.length === 0 || maxUsable <= 0) return null;

    return this.prisma.$transaction(async (tx) => {
      const code = await tx.referralCode.findFirst({
        where: { storeId: input.storeId, customerPhone: { in: variants } },
      });
      if (!code) {
        throw new BadRequestException(
          'Nenhum saldo de indicação disponível para este telefone.',
        );
      }

      const available = round2(Number(code.creditBalance || 0));
      if (available <= 0) {
        throw new BadRequestException(
          'Saldo de indicação insuficiente para uso neste pedido.',
        );
      }

      const desired =
        input.requestedAmount !== undefined && input.requestedAmount > 0
          ? Math.min(input.requestedAmount, available, maxUsable)
          : Math.min(available, maxUsable);
      const amountToUse = round2(desired);

      if (amountToUse <= 0) return null;

      // Guard atômico contra gasto duplo concorrente
      const guard = await tx.referralCode.updateMany({
        where: {
          id: code.id,
          creditBalance: { gte: amountToUse },
        },
        data: {
          creditBalance: { decrement: amountToUse },
          totalUsed: { increment: amountToUse },
        },
      });

      if (guard.count === 0) {
        throw new BadRequestException(
          'Saldo de indicação já utilizado ou insuficiente.',
        );
      }

      const txRecord = await tx.referralCreditTransaction.create({
        data: {
          storeId: input.storeId,
          referralCodeId: code.id,
          orderId: null,
          type: 'USE_CREDIT',
          amount: amountToUse,
          description: 'Uso de saldo de indicação no pedido',
        },
      });

      return {
        referralCodeId: code.id,
        transactionId: txRecord.id,
        amountUsed: amountToUse,
      };
    });
  }

  async attachCreditTransactionToOrder(transactionId: string, orderId: string) {
    await this.prisma.referralCreditTransaction.update({
      where: { id: transactionId },
      data: { orderId },
    });
  }

  /**
   * Compensação atômica quando o saldo foi reservado antes de gravar o pedido,
   * mas saveWithStockDecrement falhou.
   */
  async compensateReservedCredit(
    storeId: string,
    reserved: ReservedReferralCredit,
  ) {
    try {
      await this.prisma.$transaction(async (tx) => {
        const deleted = await tx.referralCreditTransaction.deleteMany({
          where: { id: reserved.transactionId, orderId: null },
        });
        if (deleted.count === 0) return;

        const code = await tx.referralCode.findUnique({
          where: { id: reserved.referralCodeId },
        });
        if (!code) return;

        const nextUsed = round2(
          Math.max(0, Number(code.totalUsed || 0) - reserved.amountUsed),
        );
        await tx.referralCode.update({
          where: { id: code.id },
          data: {
            creditBalance: { increment: reserved.amountUsed },
            totalUsed: nextUsed,
          },
        });

        await tx.referralCreditTransaction.create({
          data: {
            storeId,
            referralCodeId: code.id,
            orderId: null,
            type: 'REVERT_USE',
            amount: reserved.amountUsed,
            description: 'Estorno automático por falha ao criar pedido',
          },
        });
      });
    } catch (err) {
      this.logger.error(
        '[Referrals] Erro ao compensar saldo de indicação reservado:',
        err,
      );
    }
  }

  async recordPendingReferral(input: {
    storeId: string;
    referralCodeId: string;
    referrerPhone: string;
    referredPhone: string;
    orderId: string;
    referredDiscountApplied: number;
    referrerRewardAmount: number;
  }) {
    return this.prisma.referral.create({
      data: {
        storeId: input.storeId,
        referralCodeId: input.referralCodeId,
        referrerPhone: input.referrerPhone,
        referredPhone: this.cleanPhone(input.referredPhone),
        orderId: input.orderId,
        referredDiscountApplied: round2(input.referredDiscountApplied),
        referrerRewardAmount: round2(input.referrerRewardAmount),
        status: 'PENDING',
      },
    });
  }

  /**
   * Libera o prêmio ao indicador somente quando o pedido do amigo for concluído/pago.
   * 100% idempotente via updateMany condicional (status: 'PENDING').
   */
  async rewardReferralForOrder(orderId: string) {
    try {
      await this.prisma.$transaction(async (tx) => {
        const referral = await tx.referral.findUnique({
          where: { orderId },
        });
        if (!referral || referral.status !== 'PENDING') return;

        const guard = await tx.referral.updateMany({
          where: { id: referral.id, status: 'PENDING' },
          data: { status: 'REWARDED', rewardedAt: new Date() },
        });
        if (guard.count === 0) return;

        // Já premiada antes e o pagamento foi desfeito: devolve só o que foi de fato estornado
        // (último REVERT_EARN desta indicação). Líquido: um prêmio no total, nunca mais.
        const lastRevert = await tx.referralCreditTransaction.findFirst({
          where: {
            referralCodeId: referral.referralCodeId,
            orderId,
            type: 'REVERT_EARN',
          },
          orderBy: { createdAt: 'desc' },
        });
        const reward = round2(
          Number(
            lastRevert ? lastRevert.amount : referral.referrerRewardAmount || 0,
          ),
        );
        await tx.referralCode.update({
          where: { id: referral.referralCodeId },
          data: {
            creditBalance: { increment: reward },
            totalReferrals: { increment: 1 },
            totalEarned: { increment: reward },
          },
        });

        if (reward > 0) {
          await tx.referralCreditTransaction.create({
            data: {
              storeId: referral.storeId,
              referralCodeId: referral.referralCodeId,
              orderId,
              type: 'EARN_REFERRAL',
              amount: reward,
              description: `Prêmio de indicação pelo Pedido #${orderId.slice(-6).toUpperCase()}`,
            },
          });
        }
      });
    } catch (err) {
      this.logger.error(
        `[Referrals] Erro ao liberar prêmio de indicação do pedido ${orderId}:`,
        err,
      );
    }
  }

  /**
   * Pagamento desfeito com o pedido ainda aberto: a indicação volta a aguardar o pagamento.
   * REWARDED -> PENDING, estornando do indicador o prêmio que ainda estiver no saldo; PENDING e CANCELLED não mudam. O saldo que o
   * amigo usou neste pedido não é devolvido, porque o desconto continua no pedido. Ao pagar de novo,
   * rewardReferralForOrder premia uma vez só (só age em PENDING). Idempotente.
   * Cancelamento do pedido continua em revertOrderReferral (indicação Cancelada).
   */
  async reopenReferralForUnpaidOrder(orderId: string) {
    try {
      await this.prisma.$transaction(async (tx) => {
        const referral = await tx.referral.findUnique({ where: { orderId } });
        if (!referral || referral.status !== 'REWARDED') return;

        const guard = await tx.referral.updateMany({
          where: { id: referral.id, status: 'REWARDED' },
          data: { status: 'PENDING', rewardedAt: null },
        });
        if (guard.count === 0) return;

        // Estorna só o que ainda está no saldo (o indicador pode já ter gastado o crédito).
        // Decremento atômico com guarda: o saldo nunca fica negativo.
        const reward = round2(Number(referral.referrerRewardAmount || 0));
        let reverted = 0;
        for (let attempt = 0; ; attempt++) {
          const code = await tx.referralCode.findUnique({
            where: { id: referral.referralCodeId },
          });
          if (!code) return;
          reverted = round2(
            Math.min(reward, Math.max(0, Number(code.creditBalance || 0))),
          );
          const updated = await tx.referralCode.updateMany({
            where: { id: code.id, creditBalance: { gte: reverted } },
            data: {
              creditBalance: { decrement: reverted },
              totalReferrals: { decrement: 1 },
              totalEarned: { decrement: reverted },
            },
          });
          if (updated.count > 0) break;
          if (attempt >= 2) {
            throw new Error('Saldo de indicação mudou durante o estorno');
          }
        }
        // Registrado mesmo quando 0: ao pagar de novo, credita só este valor.
        if (reward > 0) {
          await tx.referralCreditTransaction.create({
            data: {
              storeId: referral.storeId,
              referralCodeId: referral.referralCodeId,
              orderId,
              type: 'REVERT_EARN',
              amount: reverted,
              description: `Estorno de prêmio: pagamento desfeito no Pedido #${orderId.slice(-6).toUpperCase()}`,
            },
          });
        }
      });
    } catch (err) {
      this.logger.error(
        `[Referrals] Erro ao reabrir indicação do pedido ${orderId}:`,
        err,
      );
    }
  }

  /**
   * Estorna uso de crédito e cancela/estorna indicação vinculada ao pedido.
   * 100% idempotente em chamadas concorrentes.
   */
  async revertOrderReferral(orderId: string) {
    try {
      await this.prisma.$transaction(async (tx) => {
        // 1. Reverte indicação (PENDING -> CANCELLED, ou REWARDED -> CANCELLED com estorno do prêmio)
        const referral = await tx.referral.findUnique({
          where: { orderId },
        });

        if (referral && referral.status === 'PENDING') {
          await tx.referral.updateMany({
            where: { id: referral.id, status: 'PENDING' },
            data: { status: 'CANCELLED' },
          });
        } else if (referral && referral.status === 'REWARDED') {
          const guard = await tx.referral.updateMany({
            where: { id: referral.id, status: 'REWARDED' },
            data: { status: 'CANCELLED' },
          });
          if (guard.count > 0) {
            const code = await tx.referralCode.findUnique({
              where: { id: referral.referralCodeId },
            });
            if (code) {
              const reward = round2(Number(referral.referrerRewardAmount || 0));
              await tx.referralCode.update({
                where: { id: code.id },
                data: {
                  creditBalance: round2(
                    Math.max(0, Number(code.creditBalance || 0) - reward),
                  ),
                  totalReferrals: Math.max(0, (code.totalReferrals || 0) - 1),
                  totalEarned: round2(
                    Math.max(0, Number(code.totalEarned || 0) - reward),
                  ),
                },
              });
              if (reward > 0) {
                await tx.referralCreditTransaction.create({
                  data: {
                    storeId: referral.storeId,
                    referralCodeId: code.id,
                    orderId,
                    type: 'REVERT_EARN',
                    amount: reward,
                    description: `Estorno de prêmio por cancelamento do Pedido #${orderId.slice(-6).toUpperCase()}`,
                  },
                });
              }
            }
          }
        }

        // 2. Estorna uso de saldo de indicação neste pedido (se ainda não estornado)
        const useTx = await tx.referralCreditTransaction.findFirst({
          where: { orderId, type: 'USE_CREDIT' },
        });
        if (useTx) {
          const alreadyReverted = await tx.referralCreditTransaction.findFirst({
            where: { orderId, type: 'REVERT_USE' },
          });
          if (!alreadyReverted) {
            const amount = round2(Number(useTx.amount || 0));
            const code = await tx.referralCode.findUnique({
              where: { id: useTx.referralCodeId },
            });
            if (code && amount > 0) {
              await tx.referralCode.update({
                where: { id: code.id },
                data: {
                  creditBalance: { increment: amount },
                  totalUsed: round2(
                    Math.max(0, Number(code.totalUsed || 0) - amount),
                  ),
                },
              });
              await tx.referralCreditTransaction.create({
                data: {
                  storeId: useTx.storeId,
                  referralCodeId: code.id,
                  orderId,
                  type: 'REVERT_USE',
                  amount,
                  description: `Estorno de saldo usado no Pedido #${orderId.slice(-6).toUpperCase()}`,
                },
              });
            }
          }
        }
      });
    } catch (err) {
      this.logger.error(
        `[Referrals] Erro ao reverter indicação do pedido ${orderId}:`,
        err,
      );
    }
  }

  async listReferrals(query?: {
    status?: string;
    search?: string;
    page?: number;
    limit?: number;
  }) {
    const storeId = this.requireStoreId();
    const page = Math.max(1, Number(query?.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query?.limit) || 20));
    const skip = (page - 1) * limit;

    const program = await this.getProgram(storeId);

    const where: Prisma.ReferralWhereInput = { storeId };
    if (query?.status && query.status !== 'ALL') {
      where.status = query.status;
    }
    if (query?.search?.trim()) {
      const s = query.search.trim();
      const digits = s.replace(/\D/g, '');
      where.OR = [
        { referrerPhone: { contains: digits || s } },
        { referredPhone: { contains: digits || s } },
        { referralCode: { code: { contains: s.toUpperCase() } } },
      ];
    }

    const [
      total,
      data,
      pendingCount,
      rewardedCount,
      cancelledCount,
      referralSums,
      creditSum,
    ] = await Promise.all([
      this.prisma.referral.count({ where }),
      this.prisma.referral.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include: {
          referralCode: {
            select: { code: true, creditBalance: true, totalReferrals: true },
          },
          order: {
            select: {
              orderNumber: true,
              customerName: true,
              totalOrder: true,
              status: true,
              paymentStatus: true,
            },
          },
        },
      }),
      this.prisma.referral.count({ where: { storeId, status: 'PENDING' } }),
      this.prisma.referral.count({ where: { storeId, status: 'REWARDED' } }),
      this.prisma.referral.count({ where: { storeId, status: 'CANCELLED' } }),
      this.prisma.referral.aggregate({
        where: { storeId, status: 'REWARDED' },
        _sum: {
          referredDiscountApplied: true,
          referrerRewardAmount: true,
        },
      }),
      this.prisma.referralCode.aggregate({
        where: { storeId },
        _sum: { creditBalance: true },
      }),
    ]);

    return {
      data,
      total,
      page,
      limit,
      program,
      summary: {
        total: pendingCount + rewardedCount + cancelledCount,
        pending: pendingCount,
        rewarded: rewardedCount,
        cancelled: cancelledCount,
        totalCreditBalance: Number(creditSum._sum.creditBalance || 0),
        totalRewardedAmount: Number(
          referralSums._sum.referrerRewardAmount || 0,
        ),
        totalReferrals: pendingCount + rewardedCount + cancelledCount,
        pendingCount,
        rewardedCount,
        cancelledCount,
        totalDiscountGiven: Number(
          referralSums._sum.referredDiscountApplied || 0,
        ),
        totalRewardsPaid: Number(referralSums._sum.referrerRewardAmount || 0),
        totalCreditInCirculation: Number(creditSum._sum.creditBalance || 0),
      },
    };
  }

  private async resolveCustomerNamesByPhone(
    storeId: string,
    phones: string[],
  ): Promise<Map<string, string>> {
    const nameMap = new Map<string, string>();
    const allVariants = Array.from(
      new Set(phones.flatMap((p) => buildExactPhoneVariants(p))),
    );
    if (allVariants.length === 0) return nameMap;

    const [customers, orders] = await Promise.all([
      this.prisma.customer.findMany({
        where: { storeId, phone: { in: allVariants } },
        select: { phone: true, name: true },
      }),
      this.prisma.order.findMany({
        where: {
          storeId,
          customerPhone: { in: allVariants },
          status: { not: 'CANCELLED' },
        },
        select: { customerPhone: true, customerName: true },
        orderBy: { createdAt: 'desc' },
        take: 200,
      }),
    ]);

    for (const c of customers) {
      if (c.name?.trim()) {
        for (const v of buildExactPhoneVariants(c.phone)) {
          if (!nameMap.has(v)) nameMap.set(v, c.name.trim());
        }
      }
    }
    for (const o of orders) {
      if (o.customerName?.trim()) {
        for (const v of buildExactPhoneVariants(o.customerPhone)) {
          if (!nameMap.has(v)) nameMap.set(v, o.customerName.trim());
        }
      }
    }
    return nameMap;
  }

  async listCodes(search?: string) {
    const storeId = this.requireStoreId();
    const where: Prisma.ReferralCodeWhereInput = { storeId };
    if (search?.trim()) {
      const s = search.trim();
      const digits = s.replace(/\D/g, '');
      where.OR = [
        { code: { contains: s.toUpperCase() } },
        { customerPhone: { contains: digits || s } },
      ];
    }
    const codes = await this.prisma.referralCode.findMany({
      where,
      include: {
        _count: {
          select: {
            referrals: {
              where: { status: { not: 'CANCELLED' } },
            },
          },
        },
      },
      orderBy: [{ creditBalance: 'desc' }, { totalReferrals: 'desc' }],
      take: 100,
    });

    const nameMap = await this.resolveCustomerNamesByPhone(
      storeId,
      codes.map((c) => c.customerPhone),
    );

    return codes.map((c) => {
      const variants = buildExactPhoneVariants(c.customerPhone);
      const resolvedName =
        variants.map((v) => nameMap.get(v)).find(Boolean) ?? null;
      const activeCount = c._count?.referrals ?? c.totalReferrals ?? 0;
      return {
        ...c,
        customerName: resolvedName,
        totalReferrals: activeCount,
        creditBalance: Number(c.creditBalance || 0),
        totalEarned: Number(c.totalEarned || 0),
        totalUsed: Number(c.totalUsed || 0),
        _count: { referrals: activeCount },
      };
    });
  }

  /**
   * Retorna o código de indicação existente do cliente ou cria um novo (uso admin, mesmo sem pedido concluído).
   */
  async getOrCreateCodeForCustomer(phone: string, customerId?: string) {
    const storeId = this.requireStoreId();
    const variants = buildExactPhoneVariants(phone);
    if (variants.length === 0) {
      throw new BadRequestException(
        'Informe um telefone válido com DDD (mínimo 10 dígitos).',
      );
    }

    let referralCode = await this.findCodeByPhone(storeId, phone);
    if (!referralCode && customerId) {
      referralCode = await this.prisma.referralCode.findFirst({
        where: { storeId, customerId },
      });
    }

    if (!referralCode) {
      let resolvedCustomerId = customerId ?? null;
      if (!resolvedCustomerId) {
        const customer = await this.prisma.customer.findFirst({
          where: { storeId, phone: { in: variants } },
          select: { id: true },
        });
        resolvedCustomerId = customer?.id ?? null;
      }

      referralCode = await this.createCodeSafely(
        storeId,
        phone,
        resolvedCustomerId,
      );
    }

    return {
      code: referralCode.code,
      customerPhone: referralCode.customerPhone,
      customerId: referralCode.customerId ?? null,
    };
  }
}
