import { Injectable, ConflictException, BadRequestException } from '@nestjs/common';
import {
  BusinessType,
  StoreSettings,
} from '../entities/store-settings.entity';
import { ISettingsRepository } from '../repositories/isettings.repository';
import {
  InvalidSeasonalThemeError,
  normalizeSeasonalTheme,
  SeasonalThemeConfig,
} from '../utils/seasonal-theme';

export interface UpdateSettingsInput {
  storeName?: string;
  logoUrl?: string | null;
  whiteLogoUrl?: string | null;
  faviconUrl?: string | null;
  topHeaderText?: string | null;
  bannerUrls?: string[];
  phone?: string;
  instagram?: string | null;
  pixelId?: string | null;
  facebookPixelEnabled?: boolean;
  facebookConversionsToken?: string | null;
  facebookConversionsApiEnabled?: boolean;
  marketingLinks?: any;
  cep?: string;
  street?: string;
  number?: string;
  neighborhood?: string;
  city?: string;
  state?: string;
  complement?: string | null;
  hideAddress?: boolean;
  savedStoreAddresses?: any;
  deliveryOriginCep?: string | null;
  deliveryOriginNumber?: string | null;
  deliveryRanges?: any;
  installmentRules?: any;
  businessHours?: any;
  isTemporarilyClosed?: boolean;
  closedNoticeMessage?: string | null;
  enableExchangePolicy?: boolean;
  ageVerificationEnabled?: boolean;
  exchangePolicy?: string | null;
  pixEnabled?: boolean;
  pixKeyType?: string | null;
  pixKey?: string | null;
  pixHolder?: string | null;
  payOnDeliveryCash?: boolean;
  payOnDeliveryCardDebit?: boolean;
  payOnDeliveryCardCredit?: boolean;
  payOnDeliveryMealVoucher?: boolean;
  payOnDeliveryFoodVoucher?: boolean;
  paymentRules?: any;
  promoPaymentMethods?: string[];
  freeShippingEnabled?: boolean;
  freeShippingMinValue?: number | null;
  minOrderEnabled?: boolean;
  minOrderValue?: number | null;
  storePickupEnabled?: boolean;
  deliveryType?: string;
  deliveryFixedFee?: number | null;
  templateId?: string;
  primaryColor?: string | null;
  secondaryColor?: string | null;
  priceColor?: string | null;
  /** Tema sazonal (decoração). `null` apaga; ausente mantém o salvo. */
  seasonalTheme?: unknown;
  defaultProductSort?: string | null;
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
  autoHideOutOfStock?: boolean;
  trackStockDefault?: boolean;
  enableStockAlertNotification?: boolean;
  showVariationsOnCard?: boolean;
  searchFilters?: any;
  paymentGateways?: any;
  businessType?: BusinessType;
  forceDisableCustomizations?: boolean;
}

@Injectable()
export class UpdateSettingsUseCase {
  constructor(private readonly settingsRepository: ISettingsRepository) {}

  async execute(input: UpdateSettingsInput): Promise<StoreSettings> {
    let seasonalTheme: SeasonalThemeConfig | null | undefined;
    if (input.seasonalTheme !== undefined) {
      try {
        seasonalTheme = normalizeSeasonalTheme(input.seasonalTheme);
      } catch (err) {
        if (err instanceof InvalidSeasonalThemeError) throw new BadRequestException(err.message);
        throw err;
      }
    }

    const existing = await this.settingsRepository.get();

    const currentBusinessType: BusinessType = existing?.businessType ?? 'POD';
    const nextBusinessType: BusinessType =
      input.businessType !== undefined ? input.businessType : currentBusinessType;

    let disableCustomizableProducts = false;
    if (nextBusinessType === 'POD' && currentBusinessType !== 'POD') {
      const customizableProductsCount = this.settingsRepository
        .countCustomizableProducts
        ? await this.settingsRepository.countCustomizableProducts()
        : 0;

      if (customizableProductsCount > 0) {
        if (!input.forceDisableCustomizations) {
          throw new ConflictException({
            message: `Existem ${customizableProductsCount} produto(s) personalizável(is). Desmarque-os ou confirme para desmarcar automaticamente antes de trocar para Vape Shop.`,
            code: 'CUSTOMIZABLE_PRODUCTS_EXIST',
            customizableProductsCount,
          });
        }
        disableCustomizableProducts = true;
      }
    }

    const base = existing || {
      storeName: 'Minha Loja',
      logoUrl: null,
      whiteLogoUrl: null,
      faviconUrl: null,
      topHeaderText: null,
      bannerUrls: [],
      phone: '',
      instagram: null,
      pixelId: null,
      marketingLinks: [],
      cep: '',
      street: '',
      number: '',
      neighborhood: '',
      city: '',
      state: '',
      complement: null,
      hideAddress: false,
      savedStoreAddresses: [],
      deliveryOriginCep: null,
      deliveryOriginNumber: null,
      deliveryRanges: [],
      installmentRules: [],
      businessHours: [],
      isTemporarilyClosed: false,
      closedNoticeMessage: null,
      enableExchangePolicy: false,
      ageVerificationEnabled: false,
      exchangePolicy: null,
      pixEnabled: false,
      pixKeyType: null,
      pixKey: null,
      pixHolder: null,
      payOnDeliveryCash: false,
      payOnDeliveryCardDebit: false,
      payOnDeliveryCardCredit: false,
      payOnDeliveryMealVoucher: false,
      payOnDeliveryFoodVoucher: false,
      paymentRules: [],
      uberDirectEnabled: false,
      uberDirectAutoDispatch: false,
      uberDirectClientId: null,
      uberDirectClientSecret: null,
      uberDirectCustomerId: null,
      uberDirectEnvironment: 'sandbox',
      uberDirectPickupInstructions: null,
      uberDirectPickupPhone: null,
      uberDirectBatchSize: 3,
      uberDirectMaxAngleDelta: 45,
      uberDirectDispatchDelayMinutes: 0,
    };

    return this.settingsRepository.save({
      storeName:
        input.storeName !== undefined ? input.storeName : base.storeName,
      logoUrl: input.logoUrl !== undefined ? input.logoUrl : base.logoUrl,
      whiteLogoUrl: input.whiteLogoUrl !== undefined ? input.whiteLogoUrl : base.whiteLogoUrl,
      faviconUrl:
        input.faviconUrl !== undefined ? input.faviconUrl : base.faviconUrl,
      topHeaderText:
        input.topHeaderText !== undefined
          ? input.topHeaderText
          : base.topHeaderText,
      bannerUrls:
        input.bannerUrls !== undefined ? input.bannerUrls : base.bannerUrls,
      phone: input.phone !== undefined ? input.phone : base.phone,
      instagram:
        input.instagram !== undefined ? input.instagram : base.instagram,
      pixelId:
        input.pixelId !== undefined ? input.pixelId : (base as any).pixelId,
      facebookPixelEnabled:
        input.facebookPixelEnabled !== undefined ? input.facebookPixelEnabled : (base as any).facebookPixelEnabled ?? false,
      facebookConversionsToken:
        input.facebookConversionsToken !== undefined ? input.facebookConversionsToken : (base as any).facebookConversionsToken,
      facebookConversionsApiEnabled:
        input.facebookConversionsApiEnabled !== undefined ? input.facebookConversionsApiEnabled : (base as any).facebookConversionsApiEnabled ?? false,
      marketingLinks:
        input.marketingLinks !== undefined ? input.marketingLinks : (base as any).marketingLinks,
      cep: input.cep !== undefined ? input.cep : base.cep,
      street: input.street !== undefined ? input.street : base.street,
      number: input.number !== undefined ? input.number : base.number,
      neighborhood:
        input.neighborhood !== undefined
          ? input.neighborhood
          : base.neighborhood,
      city: input.city !== undefined ? input.city : base.city,
      state: input.state !== undefined ? input.state : base.state,
      complement:
        input.complement !== undefined ? input.complement : base.complement,
      hideAddress:
        input.hideAddress !== undefined ? input.hideAddress : base.hideAddress,
      savedStoreAddresses:
        input.savedStoreAddresses !== undefined
          ? input.savedStoreAddresses
          : ((base as any).savedStoreAddresses || []),
      deliveryOriginCep:
        input.deliveryOriginCep !== undefined
          ? input.deliveryOriginCep
          : base.deliveryOriginCep,
      deliveryOriginNumber:
        input.deliveryOriginNumber !== undefined
          ? input.deliveryOriginNumber
          : base.deliveryOriginNumber,
      deliveryRanges:
        input.deliveryRanges !== undefined
          ? input.deliveryRanges
          : base.deliveryRanges,
      installmentRules:
        input.installmentRules !== undefined
          ? input.installmentRules
          : base.installmentRules,
      pixEnabled:
        input.pixEnabled !== undefined ? input.pixEnabled : base.pixEnabled,
      pixKeyType:
        input.pixKeyType !== undefined ? input.pixKeyType : base.pixKeyType,
      pixKey: input.pixKey !== undefined ? input.pixKey : base.pixKey,
      pixHolder:
        input.pixHolder !== undefined ? input.pixHolder : base.pixHolder,
      payOnDeliveryCash:
        input.payOnDeliveryCash !== undefined
          ? input.payOnDeliveryCash
          : base.payOnDeliveryCash,
      payOnDeliveryCardDebit:
        input.payOnDeliveryCardDebit !== undefined
          ? input.payOnDeliveryCardDebit
          : base.payOnDeliveryCardDebit,
      payOnDeliveryCardCredit:
        input.payOnDeliveryCardCredit !== undefined
          ? input.payOnDeliveryCardCredit
          : base.payOnDeliveryCardCredit,
      payOnDeliveryMealVoucher:
        input.payOnDeliveryMealVoucher !== undefined
          ? input.payOnDeliveryMealVoucher
          : base.payOnDeliveryMealVoucher,
      payOnDeliveryFoodVoucher:
        input.payOnDeliveryFoodVoucher !== undefined
          ? input.payOnDeliveryFoodVoucher
          : base.payOnDeliveryFoodVoucher,
      paymentRules:
        input.paymentRules !== undefined
          ? input.paymentRules
          : base.paymentRules,
      promoPaymentMethods:
        input.promoPaymentMethods !== undefined
          ? input.promoPaymentMethods
          : ((base as any).promoPaymentMethods ?? ['pix']),
      businessHours:
        input.businessHours !== undefined
          ? input.businessHours
          : base.businessHours,
      isTemporarilyClosed:
        input.isTemporarilyClosed !== undefined
          ? input.isTemporarilyClosed
          : base.isTemporarilyClosed,
      closedNoticeMessage:
        input.closedNoticeMessage !== undefined
          ? input.closedNoticeMessage
          : base.closedNoticeMessage,
      enableExchangePolicy:
        input.enableExchangePolicy !== undefined
          ? input.enableExchangePolicy
          : base.enableExchangePolicy,
        ageVerificationEnabled:
          input.ageVerificationEnabled !== undefined
            ? input.ageVerificationEnabled
            : (base.ageVerificationEnabled ?? false),
      exchangePolicy:
        input.exchangePolicy !== undefined
          ? input.exchangePolicy
          : base.exchangePolicy,
      freeShippingEnabled:
        input.freeShippingEnabled !== undefined
          ? input.freeShippingEnabled
          : (base as any).freeShippingEnabled,
      freeShippingMinValue:
        input.freeShippingMinValue !== undefined
          ? input.freeShippingMinValue
          : (base as any).freeShippingMinValue,
      minOrderEnabled:
        input.minOrderEnabled !== undefined
          ? input.minOrderEnabled
          : (base as any).minOrderEnabled,
      minOrderValue:
        input.minOrderValue !== undefined
          ? input.minOrderValue
          : (base as any).minOrderValue,
      storePickupEnabled:
        input.storePickupEnabled !== undefined
          ? input.storePickupEnabled
          : (base as any).storePickupEnabled,
      deliveryType:
        input.deliveryType !== undefined
          ? input.deliveryType
          : (base as any).deliveryType,
      deliveryFixedFee:
        input.deliveryFixedFee !== undefined
          ? input.deliveryFixedFee
          : (base as any).deliveryFixedFee,
      templateId:
        input.templateId !== undefined
          ? input.templateId
          : (base as any).templateId,
      primaryColor:
        input.primaryColor !== undefined
          ? input.primaryColor
          : (base as any).primaryColor,
      secondaryColor:
        input.secondaryColor !== undefined
          ? input.secondaryColor
          : (base as any).secondaryColor,
      priceColor:
        input.priceColor !== undefined
          ? input.priceColor
          : (base as any).priceColor,
      seasonalTheme:
        seasonalTheme !== undefined
          ? seasonalTheme
          : ((base as any).seasonalTheme ?? null),
      defaultProductSort:
        input.defaultProductSort !== undefined
          ? input.defaultProductSort
          : (base as any).defaultProductSort,
      vendizapAuthId:
        input.vendizapAuthId !== undefined
          ? input.vendizapAuthId
          : (base as any).vendizapAuthId,
      vendizapAuthSecret:
        input.vendizapAuthSecret !== undefined
          ? input.vendizapAuthSecret
          : (base as any).vendizapAuthSecret,

      uberDirectEnabled:
        input.uberDirectEnabled !== undefined
          ? input.uberDirectEnabled
          : (base as any).uberDirectEnabled ?? false,
      uberDirectAutoDispatch:
        input.uberDirectAutoDispatch !== undefined
          ? input.uberDirectAutoDispatch
          : (base as any).uberDirectAutoDispatch ?? false,
      uberDirectClientId:
        input.uberDirectClientId !== undefined
          ? input.uberDirectClientId
          : (base as any).uberDirectClientId ?? null,
      uberDirectClientSecret:
        input.uberDirectClientSecret !== undefined
          ? input.uberDirectClientSecret
          : (base as any).uberDirectClientSecret ?? null,
      uberDirectCustomerId:
        input.uberDirectCustomerId !== undefined
          ? input.uberDirectCustomerId
          : (base as any).uberDirectCustomerId ?? null,
      uberDirectEnvironment:
        input.uberDirectEnvironment !== undefined
          ? input.uberDirectEnvironment
          : (base as any).uberDirectEnvironment ?? 'sandbox',
      uberDirectPickupInstructions:
        input.uberDirectPickupInstructions !== undefined
          ? input.uberDirectPickupInstructions
          : (base as any).uberDirectPickupInstructions ?? null,
      uberDirectPickupPhone:
        input.uberDirectPickupPhone !== undefined
          ? input.uberDirectPickupPhone
          : (base as any).uberDirectPickupPhone ?? null,
      uberDirectBatchSize:
        input.uberDirectBatchSize !== undefined
          ? input.uberDirectBatchSize
          : (base as any).uberDirectBatchSize ?? 3,
      uberDirectMaxAngleDelta:
        input.uberDirectMaxAngleDelta !== undefined
          ? input.uberDirectMaxAngleDelta
          : (base as any).uberDirectMaxAngleDelta ?? 45,
      uberDirectDispatchDelayMinutes:
        input.uberDirectDispatchDelayMinutes !== undefined
          ? input.uberDirectDispatchDelayMinutes
          : (base as any).uberDirectDispatchDelayMinutes ?? 0,
      autoHideOutOfStock:
        input.autoHideOutOfStock !== undefined
          ? input.autoHideOutOfStock
          : (base as any).autoHideOutOfStock,
      trackStockDefault:
        input.trackStockDefault !== undefined
          ? input.trackStockDefault
          : (base as any).trackStockDefault,
      enableStockAlertNotification:
        input.enableStockAlertNotification !== undefined
          ? input.enableStockAlertNotification
          : (base as any).enableStockAlertNotification,
      showVariationsOnCard:
        input.showVariationsOnCard !== undefined
          ? input.showVariationsOnCard
          : (base as any).showVariationsOnCard !== undefined
            ? (base as any).showVariationsOnCard
            : true,
      searchFilters:
        input.searchFilters !== undefined
          ? input.searchFilters
          : ((base as any).searchFilters ?? []),
      paymentGateways:
        input.paymentGateways !== undefined
          ? input.paymentGateways
          : (base as any).paymentGateways,
      businessType: nextBusinessType,
    }, { disableCustomizableProducts });
  }
}
