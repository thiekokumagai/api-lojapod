import { calculateLoyaltyEarning } from './calculate-loyalty-earning';

describe('calculateLoyaltyEarning', () => {
  const program = { minOrderValue: 20, pointsPerReal: 2, cashbackPercent: 5 };

  it('calcula selo, pontos e cashback do pedido', () => {
    expect(calculateLoyaltyEarning(program, 35.5)).toEqual({
      stamps: 1,
      points: 71,
      cashback: 1.78,
    });
  });

  it('retorna null abaixo do valor mínimo', () => {
    expect(calculateLoyaltyEarning(program, 19.99)).toBeNull();
  });

  it('usa os padrões do crédito quando o programa não define taxas', () => {
    expect(calculateLoyaltyEarning({}, 100)).toEqual({
      stamps: 1,
      points: 100,
      cashback: 5,
    });
  });

  it('retorna null para total inválido', () => {
    expect(calculateLoyaltyEarning({}, 'abc')).toBeNull();
  });
});
