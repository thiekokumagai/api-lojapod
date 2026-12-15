import type { CourierImpact } from '../../../couriers/domain/utils/courier-fee';

// Mensagem mostrada ao admin quando tenta cancelar um pedido já entregue.
export const CANNOT_CANCEL_COMPLETED_ORDER_MESSAGE =
  'Este pedido já foi entregue e não pode ser cancelado.';

export enum OrderStatus {
  PENDING = 'PENDING',
  CONFIRMED = 'CONFIRMED',
  DISPATCHED = 'DISPATCHED',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
}

export enum PaymentStatus {
  PENDING = 'PENDING',
  PAID = 'PAID',
}

export interface OrderItem {
  id: string;
  orderId: string;
  productId: string | null;
  productItemId: string | null;
  productName: string;
  price: number;
  quantity: number;
  variation: string | null;
  observation?: string | null;
  imageUrl?: string;
  costPrice?: number;
  categoryName?: string | null;
  comboId?: string | null;
  isCombo?: boolean;
  comboSnapshot?: any;
  isOrderBump?: boolean;
  orderBumpId?: string | null;
  isCustomized?: boolean;
  customizationSnapshot?: any;
  /** Venda por peso: peso líquido (kg), preço por kg usado e origem do peso. Nulos nos demais itens. */
  weightKg?: number | null;
  unitPricePerKg?: number | null;
  weightSource?: 'SCALE' | 'MANUAL' | null;
  /** false quando a venda não baixou estoque (produto sem controle). Definido pelo repositório na gravação. */
  stockTracked?: boolean;
  comboSelections?: Array<{
    productId: string;
    productItemId?: string;
    variation?: string;
  }>;
}

export class Order {
  id: string;
  orderNumber: number;
  customerName: string;
  customerPhone: string;
  customerId?: string | null;
  storeId?: string | null;

  itemsTotal: number;
  freight: number;
  totalOrder: number;
  totalReceived: number;
  cardFee: number;

  paymentDiscount: number;
  installmentSurcharge: number;
  couponDiscount: number;
  couponFreightDiscount: number;
  receiptDiscount: number;
  referralCodeUsed?: string | null;
  referralDiscount?: number;
  referralCreditUsed?: number;
  receiptSurcharge: number;

  amountProvided?: number | null;
  changeAmount?: number | null;

  appliedTaxRule?: Record<string, any> | null;
  appliedCouponRule?: Record<string, any> | null;

  paymentType: string;
  paymentMethod: string;
  pixKey: string | null;
  onlineGateway?: string | null;
  gatewayCheckoutUrl?: string | null;
  deliveryModality?: string;

  street: string;
  number: string;
  neighborhood: string;
  city: string;
  state: string;
  cep: string;
  complement: string | null;
  observation: string | null;

  status: OrderStatus;
  paymentStatus: PaymentStatus;
  installments?: number;
  paymentDate?: Date | null;
  isPrinted: boolean;

  // Uber Direct
  uberDeliveryId?: string | null;
  uberDeliveryStatus?: string | null;
  uberDeliveryFee?: number | null;
  uberTrackingUrl?: string | null;
  uberBatchId?: string | null;

  createdAt: Date;
  updatedAt: Date;

  couponId?: string | null;
  coupon?: {
    title: string;
    type: string;
  } | null;

  courierTransactionId?: string | null;
  courier?: {
    id: string;
    name: string;
  } | null;

  /**
   * Só na resposta de cancelar/reativar (não vai para o banco nem para o socket): como a taxa da rota
   * do motoboy foi afetada, para o admin oferecer o ajuste.
   */
  courierImpact?: CourierImpact | null;

  /** Só na resposta de recuperar pedido cancelado: por que a indicação continuou Cancelada. */
  referralNotice?: string | null;

  loyaltyRedemption?: {
    id: string;
    rewardTitle: string;
    rewardType: string;
    status: string;
  } | null;

  loyaltyStatus?: {
    programType: string;
    rewardText: string;
    currentStamps: number;
    stampsRequired: number;
    pointsBalance: number;
    cashbackBalance: number;
    totalCompleted: number;
    currentTierPercent: number;
    status: string;
    /** Quanto este pedido ainda vai render quando for pago/concluído (0 se já creditado ou não pontua). */
    pendingStamps: number;
    pendingPoints: number;
    pendingCashback: number;
    /** O pedido já pontuou (creditado). */
    orderEarned?: boolean;
  } | null;

  items?: OrderItem[];

  constructor(data: Partial<Order>) {
    Object.assign(this, data);
  }

  cancel(): void {
    if (this.status === OrderStatus.COMPLETED) {
      throw new Error(CANNOT_CANCEL_COMPLETED_ORDER_MESSAGE);
    }
    this.status = OrderStatus.CANCELLED;
  }
}
