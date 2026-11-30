export interface LoyaltyEarningProgram {
  minOrderValue?: unknown;
  pointsPerReal?: unknown;
  cashbackPercent?: unknown;
}

export interface LoyaltyEarning {
  stamps: number;
  points: number;
  cashback: number;
}

/**
 * Quanto um pedido rende no programa de fidelidade.
 * Fonte única da regra: usada no crédito (processOrderCompleted) e na previsão impressa no cupom.
 * Retorna null quando o pedido não atinge o valor mínimo do programa.
 */
export function calculateLoyaltyEarning(
  program: LoyaltyEarningProgram,
  orderTotal: unknown,
): LoyaltyEarning | null {
  const orderAmount = Number(orderTotal || 0);
  const minOrderValue = Number(program.minOrderValue || 0);
  if (!Number.isFinite(orderAmount) || orderAmount < minOrderValue) return null;

  return {
    stamps: 1,
    points: Math.round(orderAmount * Number(program.pointsPerReal || 1)),
    cashback:
      Math.round(
        orderAmount * (Number(program.cashbackPercent || 5) / 100) * 100,
      ) / 100,
  };
}
