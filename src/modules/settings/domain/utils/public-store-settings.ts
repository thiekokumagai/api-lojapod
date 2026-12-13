import { toPublicMercadoPago } from '../../../payments/domain/utils/mercadopago-config';
import { resolveActiveSeasonalTheme } from './seasonal-theme';

/**
 * Configurações que a vitrine pública (GET /store/settings, sem login) pode ver.
 *
 * ALLOWLIST: só entra o que está listado aqui. Campo novo nas configurações NÃO vai para a vitrine
 * até ser incluído de propósito. Nunca incluir token, secret, senha, credencial de integração
 * (Facebook Conversions, Vendizap, Uber Direct, gateways) nem dados internos de operação.
 */
export const PUBLIC_STORE_SETTINGS_FIELDS = [
  'storeId',
  'storeName',
  'businessType',
  'templateId',
  'primaryColor',
  'secondaryColor',
  'priceColor',
  'defaultProductSort',
  'logoUrl',
  'whiteLogoUrl',
  'faviconUrl',
  'topHeaderText',
  'bannerUrls',
  'phone',
  'instagram',
  // Pixel do navegador (id público, vai no HTML do Facebook)
  'pixelId',
  'facebookPixelEnabled',
  'facebookConversionsApiEnabled',
  'marketingLinks',
  // Endereço da loja (aparece no rodapé e serve de origem do frete)
  'cep',
  'street',
  'number',
  'neighborhood',
  'city',
  'state',
  'complement',
  'hideAddress',
  'deliveryOriginCep',
  'deliveryOriginNumber',
  // Frete, pedido mínimo e retirada
  'deliveryType',
  'deliveryRanges',
  'deliveryFixedFee',
  'freeShippingEnabled',
  'freeShippingMinValue',
  'minOrderEnabled',
  'minOrderValue',
  'storePickupEnabled',
  // Horário e avisos
  'businessHours',
  'isTemporarilyClosed',
  'closedNoticeMessage',
  'enableExchangePolicy',
  'ageVerificationEnabled',
  'exchangePolicy',
  // Pagamento (a chave Pix é mostrada ao cliente para pagar; some no Pix na maquininha)
  'pixEnabled',
  'pixKeyType',
  'pixKey',
  'pixHolder',
  'payOnDeliveryCash',
  'payOnDeliveryCardDebit',
  'payOnDeliveryCardCredit',
  'payOnDeliveryMealVoucher',
  'payOnDeliveryFoodVoucher',
  'promoPaymentMethods',
  'paymentRules',
  'installmentRules',
  // Catálogo
  'autoHideOutOfStock',
  'enableStockAlertNotification',
  'showVariationsOnCard',
  'searchFilters',
] as const;

/** Campos que nunca podem aparecer na vitrine (usado nos testes como rede de segurança). */
export const SENSITIVE_STORE_SETTINGS_FIELDS = [
  'facebookConversionsToken',
  'vendizapAuthId',
  'vendizapAuthSecret',
  'uberDirectEnabled',
  'uberDirectAutoDispatch',
  'uberDirectClientId',
  'uberDirectClientSecret',
  'uberDirectCustomerId',
  'uberDirectEnvironment',
  'uberDirectPickupInstructions',
  'uberDirectPickupPhone',
  'uberDirectBatchSize',
  'uberDirectMaxAngleDelta',
  'uberDirectDispatchDelayMinutes',
  'savedStoreAddresses',
  'seasonalTheme',
] as const;

/** Só os sinais que a vitrine precisa dos gateways; credenciais ficam no servidor. */
type Loose = Record<string, unknown>;
const asObject = (v: unknown): Loose | null =>
  v && typeof v === 'object' ? (v as Loose) : null;

/** Gateway reduzido a "está ligado / aceita cartão" (sem chave nenhuma). */
const onOff = (v: unknown) => {
  const g = asObject(v);
  return g
    ? { enabled: !!g.enabled, acceptCreditCard: !!g.acceptCreditCard }
    : null;
};

function toPublicGateways(raw: unknown): Loose {
  const gateways = asObject(raw);
  const out: Loose = {};
  if (!gateways) return out;
  if (gateways.pixOnTerminal === true) out.pixOnTerminal = true;
  const infinitepay = onOff(gateways.infinitepay);
  if (infinitepay) out.infinitepay = infinitepay;
  if (gateways.mercadopago) {
    // Só o que a vitrine precisa: a public key vai ao navegador; access token e webhook secret nunca
    out.mercadopago = toPublicMercadoPago(gateways);
  }
  const asaas = onOff(gateways.asaas);
  if (asaas) out.asaas = asaas;
  return out;
}

/** Monta a resposta pública da vitrine a partir das configurações completas (allowlist). */
export function toPublicStoreSettings(
  settings: Record<string, any>,
  now: Date = new Date(),
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const field of PUBLIC_STORE_SETTINGS_FIELDS) {
    if (settings[field] !== undefined) out[field] = settings[field];
  }
  out.businessType = settings.businessType ?? 'POD';

  const paymentGateways = toPublicGateways(settings.paymentGateways);
  out.paymentGateways = paymentGateways;
  // Pix na maquininha: o cliente não recebe chave, titular nem copia e cola
  if (paymentGateways.pixOnTerminal) {
    out.pixKey = null;
    out.pixKeyType = null;
    out.pixHolder = null;
  }

  // Tema sazonal: só o que está valendo agora (calculado aqui, não depende do relógio do celular)
  out.activeSeasonalTheme = resolveActiveSeasonalTheme(
    settings.seasonalTheme,
    now,
  );
  return out;
}
