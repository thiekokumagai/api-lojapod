import { StoreSettingsController } from './store-settings.controller';
import {
  PUBLIC_STORE_SETTINGS_FIELDS,
  SENSITIVE_STORE_SETTINGS_FIELDS,
} from '../../domain/utils/public-store-settings';
import type { GetSettingsUseCase } from '../../domain/use-cases/get-settings.use-case';

/** Configurações com TODAS as colunas preenchidas, segredos com valores falsos marcados. */
const fullSettings = () => ({
  id: 'settings-id',
  storeId: 'store-1',
  storeName: 'Loja',
  businessType: 'POD',
  templateId: 'classic',
  primaryColor: '#dc2626',
  secondaryColor: '#18181b',
  priceColor: '#16a34a',
  defaultProductSort: 'newest',
  logoUrl: 'settings/logo.png',
  whiteLogoUrl: null,
  faviconUrl: null,
  topHeaderText: 'Frete grátis',
  bannerUrls: [],
  phone: '(67) 99999-0000',
  instagram: '@loja',
  pixelId: 'PIXEL_PUBLICO',
  facebookPixelEnabled: true,
  facebookConversionsApiEnabled: true,
  facebookConversionsToken: 'SEGREDO_FB_CONVERSIONS',
  marketingLinks: [],
  cep: '79000-000',
  street: 'Rua A',
  number: '1',
  neighborhood: 'Centro',
  city: 'Campo Grande',
  state: 'MS',
  complement: null,
  hideAddress: false,
  savedStoreAddresses: [{ street: 'ENDERECO_INTERNO' }],
  deliveryOriginCep: '79000-000',
  deliveryOriginNumber: '1',
  deliveryRanges: { ranges: [] },
  deliveryType: 'DISTANCE',
  deliveryFixedFee: 10,
  freeShippingEnabled: false,
  freeShippingMinValue: null,
  minOrderEnabled: false,
  minOrderValue: null,
  storePickupEnabled: true,
  installmentRules: [],
  businessHours: [],
  isTemporarilyClosed: false,
  closedNoticeMessage: null,
  enableExchangePolicy: false,
  exchangePolicy: null,
  pixEnabled: true,
  pixKeyType: 'EMAIL',
  pixKey: 'pix@loja.com',
  pixHolder: 'Loja LTDA',
  payOnDeliveryCash: true,
  payOnDeliveryCardDebit: true,
  payOnDeliveryCardCredit: true,
  payOnDeliveryMealVoucher: false,
  payOnDeliveryFoodVoucher: false,
  promoPaymentMethods: ['pix'],
  paymentRules: [],
  paymentGateways: {
    infinitepay: {
      enabled: true,
      acceptCreditCard: true,
      apiKey: 'SEGREDO_INFINITEPAY',
    },
    asaas: { enabled: true, acceptCreditCard: true, apiKey: 'SEGREDO_ASAAS' },
  },
  vendizapAuthId: 'SEGREDO_VENDIZAP_ID',
  vendizapAuthSecret: 'SEGREDO_VENDIZAP_SECRET',
  uberDirectEnabled: true,
  uberDirectAutoDispatch: true,
  uberDirectClientId: 'SEGREDO_UBER_CLIENT_ID',
  uberDirectClientSecret: 'SEGREDO_UBER_CLIENT_SECRET',
  uberDirectCustomerId: 'SEGREDO_UBER_CUSTOMER_ID',
  uberDirectEnvironment: 'production',
  uberDirectPickupInstructions: 'INTERNO_INSTRUCOES',
  uberDirectPickupPhone: 'INTERNO_TELEFONE',
  uberDirectBatchSize: 3,
  uberDirectMaxAngleDelta: 45,
  uberDirectDispatchDelayMinutes: 0,
  autoHideOutOfStock: true,
  enableStockAlertNotification: true,
  showVariationsOnCard: true,
  searchFilters: [],
  seasonalTheme: null,
  createdAt: new Date(),
  updatedAt: new Date(),
});

const publicResponse = async (settings: Record<string, unknown>) => {
  const useCase = { execute: jest.fn().mockResolvedValue(settings) };
  const controller = new StoreSettingsController(
    useCase as unknown as GetSettingsUseCase,
    {} as any,
    {} as any,
  );
  return (await controller.getStoreSettings()) as unknown as Record<
    string,
    unknown
  >;
};

describe('GET /store/settings (pública): só a allowlist sai', () => {
  it('nenhum campo sensível aparece, nem com valor', async () => {
    const result = await publicResponse(fullSettings());
    for (const field of SENSITIVE_STORE_SETTINGS_FIELDS) {
      expect(result).not.toHaveProperty(field);
    }
    const json = JSON.stringify(result);
    expect(json).not.toMatch(/SEGREDO_|INTERNO_|ENDERECO_INTERNO/);
  });

  it('só sai o que está na allowlist (campo novo não vaza por padrão)', async () => {
    const result = await publicResponse({
      ...fullSettings(),
      novoCampoSecreto: 'SEGREDO_NOVO',
    });
    const allowed = new Set<string>([
      ...PUBLIC_STORE_SETTINGS_FIELDS,
      'paymentGateways',
      'activeSeasonalTheme',
    ]);
    for (const key of Object.keys(result)) {
      expect(allowed.has(key)).toBe(true);
    }
  });

  it('o catálogo continua recebendo o que usa (loja, frete, horário, Pix, Pixel, gateways)', async () => {
    const result = await publicResponse(fullSettings());
    expect(result).toMatchObject({
      storeId: 'store-1',
      storeName: 'Loja',
      pixelId: 'PIXEL_PUBLICO',
      facebookPixelEnabled: true,
      pixKey: 'pix@loja.com',
      deliveryType: 'DISTANCE',
      deliveryFixedFee: 10,
      businessHours: [],
      storePickupEnabled: true,
      activeSeasonalTheme: null,
    });
    expect(result.paymentGateways).toEqual({
      infinitepay: { enabled: true, acceptCreditCard: true },
      asaas: { enabled: true, acceptCreditCard: true },
    });
  });
});
