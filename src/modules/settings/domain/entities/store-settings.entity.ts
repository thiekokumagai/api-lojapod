export interface PaymentRule {
  id: string;
  paymentMethod: string; // 'pix' | 'cash' | 'debit' | 'credit'
  type: 'discount' | 'charge';
  value: number;
  maxInstallments?: number;
}

import type { SeasonalThemeConfig } from '../utils/seasonal-theme';

export type BusinessType = 'POD' | 'FOOD' | 'ACAI';

export interface StoreSettings {
  id: string;
  storeName: string;
  businessType?: BusinessType;
  templateId?: string;
  primaryColor?: string | null;
  secondaryColor?: string | null;
  priceColor?: string | null;
  /** Tema sazonal (decoração, ex.: Natal). Não é o templateId. */
  seasonalTheme?: SeasonalThemeConfig | null;
  defaultProductSort?: string | null;
  logoUrl: string | null;
  whiteLogoUrl: string | null;
  faviconUrl: string | null;
  topHeaderText: string | null;
  bannerUrls: string[];
  phone: string;
  instagram: string | null;
  pixelId: string | null;
  facebookPixelEnabled: boolean;
  facebookConversionsToken: string | null;
  facebookConversionsApiEnabled: boolean;
  marketingLinks: any;

  // Endereço
  cep: string;
  street: string;
  number: string;
  neighborhood: string;
  city: string;
  state: string;
  complement: string | null;
  hideAddress: boolean;
  savedStoreAddresses?: any;

  deliveryOriginCep: string | null;
  deliveryOriginNumber: string | null;
  deliveryRanges: any;
  installmentRules: any;
  businessHours: any;
  isTemporarilyClosed: boolean;
  closedNoticeMessage: string | null;
  enableExchangePolicy: boolean;
  ageVerificationEnabled: boolean;
  exchangePolicy: string | null;

  // Pagamentos
  pixEnabled: boolean;
  pixKeyType: string | null;
  pixKey: string | null;
  pixHolder: string | null;

  payOnDeliveryCash: boolean;
  payOnDeliveryCardDebit: boolean;
  payOnDeliveryCardCredit: boolean;
  payOnDeliveryMealVoucher: boolean;
  payOnDeliveryFoodVoucher: boolean;

  // Formas de pagamento que mantêm o preço promocional (pix, credit, debit, cash, meal_voucher, food_voucher)
  promoPaymentMethods?: string[];

  paymentRules: any; // Mapeado para Array de PaymentRule ou nulo
  paymentGateways?: any; // Configurações de gateways online (InfinitePay, etc.)

  // Frete e Retirada
  freeShippingEnabled?: boolean;
  freeShippingMinValue?: number | null;
  minOrderEnabled?: boolean;
  minOrderValue?: number | null;
  storePickupEnabled?: boolean;
  deliveryType?: string;
  deliveryFixedFee?: number | null;

  vendizapAuthId?: string | null;
  vendizapAuthSecret?: string | null;

  // Uber Direct
  uberDirectEnabled?: boolean;
  uberDirectAutoDispatch?: boolean;
  uberDirectClientId?: string | null;
  uberDirectClientSecret?: string | null;
  uberDirectCustomerId?: string | null;
  uberDirectEnvironment?: string;
  uberDirectPickupInstructions?: string | null;
  uberDirectPickupPhone?: string | null;
  uberDirectBatchSize?: number;
  uberDirectMaxAngleDelta?: number;
  uberDirectDispatchDelayMinutes?: number;

  // Estoque e Disponibilidade
  autoHideOutOfStock?: boolean;
  /** Padrão da loja para controle de estoque (Product.trackStock null segue este valor). */
  trackStockDefault?: boolean;
  enableStockAlertNotification?: boolean;
  showVariationsOnCard?: boolean;
  searchFilters?: any;

  createdAt: Date;
  updatedAt: Date;
}
