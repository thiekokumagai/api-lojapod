import { computeSettlementPayment, type PaymentRule } from './settlement-payment';

const base = {
  paymentMethod: 'Dinheiro',
  itemsTotal: 100,
  freight: 10,
  paymentDiscount: 0,
  installmentSurcharge: 0,
  couponDiscount: 0,
  couponFreightDiscount: 0,
  receiptDiscount: 0,
  receiptSurcharge: 0,
};

const rules: PaymentRule[] = [
  { paymentMethod: 'pix', type: 'discount', value: 5 },
  { paymentMethod: 'credit', type: 'charge', value: 4, parcelaMin: 1, parcelaMax: 1, passedToCustomer: true },
  { paymentMethod: 'debit', type: 'charge', value: 2, passedToCustomer: false },
];

describe('computeSettlementPayment', () => {
  it('mesma forma: mantém descontos e acréscimos gravados e o texto original da forma', () => {
    const p = computeSettlementPayment({ ...base, paymentMethod: 'Cartão de Crédito', installmentSurcharge: 4.4 }, null, rules);
    expect(p).toMatchObject({
      paymentMethod: 'Cartão de Crédito',
      paymentType: 'entrega',
      installmentSurcharge: 4.4,
      totalOrder: 114.4,
      totalReceived: 114.4,
      installments: 1,
    });
    expect(p.cardFee).toBe(4.58); // 4% de 114,40
  });

  it('dinheiro → Pix: aplica o desconto do Pix sobre os itens e marca como online', () => {
    const p = computeSettlementPayment(base, 'pix', rules);
    expect(p).toMatchObject({ paymentMethod: 'pix', paymentType: 'online', paymentDiscount: 5, totalOrder: 105, cardFee: 0 });
  });

  it('com Pix na maquininha, o Pix fica como pagamento na entrega (mantém o desconto do Pix)', () => {
    const p = computeSettlementPayment(base, 'pix', rules, { pixOnTerminal: true });
    expect(p).toMatchObject({ paymentMethod: 'pix', paymentType: 'entrega', paymentDiscount: 5, totalOrder: 105 });
  });

  it('Pix → crédito: tira o desconto do Pix e cobra o acréscimo repassado', () => {
    const p = computeSettlementPayment({ ...base, paymentMethod: 'pix', paymentDiscount: 5 }, 'credit', rules);
    expect(p).toMatchObject({ paymentMethod: 'credit', paymentDiscount: 0, installmentSurcharge: 4.4, totalOrder: 114.4 });
  });

  it('débito com taxa não repassada: sem acréscimo para o cliente, mas com taxa para a loja', () => {
    const p = computeSettlementPayment(base, 'debit', rules);
    expect(p).toMatchObject({ installmentSurcharge: 0, totalOrder: 110, cardFee: 2.2 });
  });

  it('sem regras: só troca a forma e soma os valores do pedido', () => {
    const p = computeSettlementPayment({ ...base, couponDiscount: 10, receiptSurcharge: 1 }, 'debit', null);
    expect(p).toMatchObject({ totalOrder: 101, cardFee: 0 });
  });
});
