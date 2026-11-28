import { canonicalPaymentMethod } from './payment-method-label';

/** Formas que o acerto do motoboy aceita (o motoboy só recebe na entrega). */
export const SETTLEMENT_PAYMENT_METHODS = ['cash', 'pix', 'credit', 'debit', 'meal_voucher', 'food_voucher'] as const;
export type SettlementPaymentMethod = (typeof SETTLEMENT_PAYMENT_METHODS)[number];

export interface PaymentRule {
  paymentMethod?: string;
  type?: string; // 'discount' | 'charge'
  value?: number;
  parcelaMin?: number;
  parcelaMax?: number;
  passedToCustomer?: boolean;
}

export interface SettlementOrderValues {
  paymentMethod: string | null;
  itemsTotal: number;
  freight: number;
  paymentDiscount: number;
  installmentSurcharge: number;
  couponDiscount: number;
  couponFreightDiscount: number;
  receiptDiscount: number;
  receiptSurcharge: number;
}

export interface SettlementPayment {
  paymentMethod: string;
  paymentType: 'online' | 'entrega';
  paymentDiscount: number;
  installmentSurcharge: number;
  totalOrder: number;
  totalReceived: number;
  cardFee: number;
  installments: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Valores da baixa de um pedido no acerto do motoboy (pagamento à vista, na entrega).
 *
 * - Mesma forma do pedido: mantém o desconto do Pix e o acréscimo do cartão já gravados.
 * - Forma trocada (ex.: era dinheiro e o cliente pagou no débito): recalcula o desconto do Pix e o
 *   acréscimo repassado do cartão com as regras da loja, como o recebimento manual do painel.
 * - Total recebido = total do pedido (o troco não entra) e a taxa do cartão segue a regra da forma.
 */
export function computeSettlementPayment(
  order: SettlementOrderValues,
  requestedMethod: SettlementPaymentMethod | null | undefined,
  rules: PaymentRule[] | null | undefined,
  /** Loja com "Pix na maquininha": o Pix é pago na entrega, na maquininha do motoboy. */
  options: { pixOnTerminal?: boolean } = {},
): SettlementPayment {
  const current = canonicalPaymentMethod(order.paymentMethod);
  const method = (requestedMethod ?? current ?? 'cash') as string;
  const changed = !!requestedMethod && requestedMethod !== current;
  const list = Array.isArray(rules) ? rules : [];

  const itemsTotal = Number(order.itemsTotal) || 0;
  const freight = Number(order.freight) || 0;
  const couponDiscount = Number(order.couponDiscount) || 0;
  const couponFreightDiscount = Number(order.couponFreightDiscount) || 0;
  const receiptDiscount = Number(order.receiptDiscount) || 0;
  const receiptSurcharge = Number(order.receiptSurcharge) || 0;

  let paymentDiscount = Number(order.paymentDiscount) || 0;
  let installmentSurcharge = Number(order.installmentSurcharge) || 0;

  if (changed) {
    paymentDiscount = 0;
    installmentSurcharge = 0;
    if (method === 'pix') {
      const rule = list.find((r) => r.paymentMethod === 'pix' && r.type === 'discount');
      if (rule && typeof rule.value === 'number') {
        const base = Math.max(0, itemsTotal - couponDiscount);
        paymentDiscount = round2(base * (rule.value / 100));
      }
    } else if (method === 'credit' || method === 'debit') {
      const rule = list.find(
        (r) =>
          r.paymentMethod === method &&
          r.type === 'charge' &&
          (method === 'debit' || (1 >= (r.parcelaMin || 0) && 1 <= (r.parcelaMax || 99))),
      );
      if (rule && typeof rule.value === 'number' && rule.passedToCustomer !== false) {
        const base = itemsTotal + freight - couponDiscount - couponFreightDiscount;
        installmentSurcharge = round2(base * (rule.value / 100));
      }
    }
  }

  const totalOrder = round2(
    itemsTotal +
      freight +
      installmentSurcharge +
      receiptSurcharge -
      paymentDiscount -
      receiptDiscount -
      couponDiscount -
      couponFreightDiscount,
  );

  const feeRule = list.find((r) =>
    method === 'credit'
      ? r.paymentMethod === 'credit' && r.type === 'charge' && 1 >= (r.parcelaMin || 0) && 1 <= (r.parcelaMax || 99)
      : r.paymentMethod === method && r.type === 'charge',
  );
  const cardFee = feeRule && typeof feeRule.value === 'number' ? round2(totalOrder * (feeRule.value / 100)) : 0;

  return {
    // Mantém o texto original do pedido quando a forma não muda (relatórios antigos continuam iguais)
    paymentMethod: changed || !order.paymentMethod ? method : order.paymentMethod,
    // Pix na maquininha é pagamento na entrega (mesma regra de pixTerminalPaymentType)
    paymentType: method === 'pix' && !options.pixOnTerminal ? 'online' : 'entrega',
    paymentDiscount,
    installmentSurcharge,
    totalOrder,
    totalReceived: totalOrder,
    cardFee,
    installments: 1,
  };
}
