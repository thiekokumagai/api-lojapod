import {
  IsString,
  IsOptional,
  IsBoolean,
  IsArray,
  IsIn,
  IsISO8601,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty } from '@nestjs/swagger';
import {
  HAT_CORNERS,
  HAT_SIZES,
  OPENING_EFFECTS,
  SEASONAL_BANNER_MAX_LENGTH,
  SEASONAL_THEME_IDS,
} from '../../domain/utils/seasonal-theme';

export class SeasonalDecorationsDto {
  @ApiProperty({ example: true, required: false })
  @IsBoolean()
  @IsOptional()
  logoHat?: boolean;

  @ApiProperty({ example: 'right', enum: HAT_CORNERS, required: false })
  @IsIn([...HAT_CORNERS])
  @IsOptional()
  hatCorner?: (typeof HAT_CORNERS)[number];

  @ApiProperty({ example: 'md', enum: HAT_SIZES, required: false })
  @IsIn([...HAT_SIZES])
  @IsOptional()
  hatSize?: (typeof HAT_SIZES)[number];

  @ApiProperty({ example: '🎄 Pedidos até 23/12 chegam antes do Natal', required: false })
  @IsString()
  @MaxLength(SEASONAL_BANNER_MAX_LENGTH)
  @IsOptional()
  bannerText?: string | null;

  @ApiProperty({ example: 'giftOpen', enum: OPENING_EFFECTS, required: false })
  @IsIn([...OPENING_EFFECTS])
  @IsOptional()
  openingEffect?: (typeof OPENING_EFFECTS)[number];

  @ApiProperty({ example: true, required: false })
  @IsBoolean()
  @IsOptional()
  snow?: boolean;

  @ApiProperty({ example: true, required: false })
  @IsBoolean()
  @IsOptional()
  lights?: boolean;
}

/** Tema sazonal (decoração da loja, ex.: Natal). Não confundir com o templateId (layout). */
export class SeasonalThemeDto {
  @ApiProperty({ example: 'christmas', enum: SEASONAL_THEME_IDS })
  @IsIn([...SEASONAL_THEME_IDS])
  themeId: (typeof SEASONAL_THEME_IDS)[number];

  @ApiProperty({ example: true })
  @IsBoolean()
  enabled: boolean;

  @ApiProperty({ example: '2026-12-01T03:00:00.000Z', required: false })
  @IsISO8601()
  @IsOptional()
  startsAt?: string | null;

  @ApiProperty({ example: '2026-12-26T02:59:59.999Z', required: false })
  @IsISO8601()
  @IsOptional()
  endsAt?: string | null;

  @ApiProperty({ type: SeasonalDecorationsDto, required: false })
  @ValidateNested()
  @Type(() => SeasonalDecorationsDto)
  @IsOptional()
  decorations?: SeasonalDecorationsDto;
}

export class UpdateSettingsDto {
  @ApiProperty({ example: 'Podi Pedir', required: false })
  @IsString()
  @IsOptional()
  storeName?: string;

  @ApiProperty({ example: 'classic', required: false })
  @IsString()
  @IsOptional()
  templateId?: string;

  @ApiProperty({ example: '#dc2626', required: false })
  @IsString()
  @IsOptional()
  primaryColor?: string | null;

  @ApiProperty({ example: '#18181b', required: false })
  @IsString()
  @IsOptional()
  secondaryColor?: string | null;

  @ApiProperty({ example: '#16a34a', required: false })
  @IsString()
  @IsOptional()
  priceColor?: string | null;

  @ApiProperty({ type: SeasonalThemeDto, required: false, nullable: true })
  @ValidateNested()
  @Type(() => SeasonalThemeDto)
  @IsOptional()
  seasonalTheme?: SeasonalThemeDto | null;

  @ApiProperty({ example: 'newest', required: false })
  @IsString()
  @IsOptional()
  defaultProductSort?: string | null;

  @ApiProperty({ example: 'https://cdn.example.com/logo.png', required: false })
  @IsString()
  @IsOptional()
  logoUrl?: string | null;

  @ApiProperty({ example: 'https://cdn.example.com/white-logo.png', required: false })
  @IsString()
  @IsOptional()
  whiteLogoUrl?: string | null;

  @ApiProperty({
    example: 'https://cdn.example.com/favicon.ico',
    required: false,
  })
  @IsString()
  @IsOptional()
  faviconUrl?: string | null;

  @ApiProperty({
    example: 'Frete grátis em compras acima de R$ 150!',
    required: false,
  })
  @IsString()
  @IsOptional()
  topHeaderText?: string | null;

  @ApiProperty({
    example: ['https://cdn.example.com/banner1.png'],
    required: false,
  })
  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  bannerUrls?: string[];

  @ApiProperty({ example: '(67) 99999-9999', required: false })
  @IsString()
  @IsOptional()
  phone?: string;

  @ApiProperty({ example: '@podemais.cg', required: false })
  @IsString()
  @IsOptional()
  instagram?: string | null;

  @ApiProperty({ example: '123456789012345', required: false })
  @IsString()
  @IsOptional()
  pixelId?: string | null;

  @ApiProperty({ example: true, required: false })
  @IsBoolean()
  @IsOptional()
  facebookPixelEnabled?: boolean;

  @ApiProperty({ example: 'EAATEOiZAha9oBSePnQ4SvWNxL4ZAlsvS8zoGkX', required: false })
  @IsString()
  @IsOptional()
  facebookConversionsToken?: string | null;

  @ApiProperty({ example: true, required: false })
  @IsBoolean()
  @IsOptional()
  facebookConversionsApiEnabled?: boolean;

  @ApiProperty({ example: [], required: false })
  @IsOptional()
  @IsArray()
  marketingLinks?: any;

  // Endereço
  @ApiProperty({ example: '79002-075', required: false })
  @IsString()
  @IsOptional()
  cep?: string;

  @ApiProperty({ example: 'Rua 14 de Julho', required: false })
  @IsString()
  @IsOptional()
  street?: string;

  @ApiProperty({ example: '1234', required: false })
  @IsString()
  @IsOptional()
  number?: string;

  @ApiProperty({ example: 'Centro', required: false })
  @IsString()
  @IsOptional()
  neighborhood?: string;

  @ApiProperty({ example: 'Campo Grande', required: false })
  @IsString()
  @IsOptional()
  city?: string;

  @ApiProperty({ example: 'MS', required: false })
  @IsString()
  @IsOptional()
  state?: string;

  @ApiProperty({ example: 'Sala 3', required: false })
  @IsString()
  @IsOptional()
  complement?: string | null;

  @ApiProperty({ example: false, required: false })
  @IsBoolean()
  @IsOptional()
  hideAddress?: boolean;

  @ApiProperty({ example: [], required: false })
  @IsOptional()
  savedStoreAddresses?: any;

  @ApiProperty({ example: '79002-075', required: false })
  @IsString()
  @IsOptional()
  deliveryOriginCep?: string | null;

  @ApiProperty({ example: '123A', required: false })
  @IsString()
  @IsOptional()
  deliveryOriginNumber?: string | null;

  @ApiProperty({ example: {}, required: false })
  @IsOptional()
  deliveryRanges?: any;

  @ApiProperty({ example: false, required: false })
  @IsBoolean()
  @IsOptional()
  freeShippingEnabled?: boolean;

  @ApiProperty({ example: 150.00, required: false })
  @IsOptional()
  freeShippingMinValue?: number | null;

  @ApiProperty({ example: false, required: false })
  @IsBoolean()
  @IsOptional()
  minOrderEnabled?: boolean;

  @ApiProperty({ example: 30.00, required: false })
  @IsOptional()
  minOrderValue?: number | null;

  @ApiProperty({ example: false, required: false })
  @IsBoolean()
  @IsOptional()
  storePickupEnabled?: boolean;

  @ApiProperty({ example: 'DISTANCE', required: false })
  @IsString()
  @IsOptional()
  deliveryType?: string;

  @ApiProperty({ example: 10.00, required: false })
  @IsOptional()
  deliveryFixedFee?: number | null;
  @ApiProperty({ example: [], required: false })
  @IsOptional()
  @IsArray()
  installmentRules?: any;

  @ApiProperty({ example: [], required: false })
  @IsOptional()
  @IsArray()
  businessHours?: any;

  @ApiProperty({ example: false, required: false })
  @IsBoolean()
  @IsOptional()
  isTemporarilyClosed?: boolean;

  @ApiProperty({ example: 'Loja pausada temporariamente para balanço.', required: false })
  @IsString()
  @IsOptional()
  closedNoticeMessage?: string | null;

  // Pagamentos
  @ApiProperty({ example: true, required: false })
  @IsBoolean()
  @IsOptional()
  pixEnabled?: boolean;

  @ApiProperty({ example: ['pix'], required: false })
  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  promoPaymentMethods?: string[];

  @ApiProperty({ example: true, required: false })
  @IsBoolean()
  @IsOptional()
  enableExchangePolicy?: boolean;

  @ApiProperty({
    example: false,
    required: false,
    description:
      'Loja com produtos para maiores de 18 anos: a vitrine pergunta a idade ao abrir',
  })
  @IsBoolean()
  @IsOptional()
  ageVerificationEnabled?: boolean;

  @ApiProperty({ example: 'Política de trocas da loja...', required: false })
  @IsString()
  @IsOptional()
  exchangePolicy?: string | null;

  @ApiProperty({ example: 'EMAIL', required: false })
  @IsString()
  @IsOptional()
  pixKeyType?: string | null;

  @ApiProperty({ example: 'podemais@email.com', required: false })
  @IsString()
  @IsOptional()
  pixKey?: string | null;

  @ApiProperty({ example: 'Podi Pedir E-commerce LTDA', required: false })
  @IsString()
  @IsOptional()
  pixHolder?: string | null;

  @ApiProperty({ example: true, required: false })
  @IsBoolean()
  @IsOptional()
  payOnDeliveryCash?: boolean;

  @ApiProperty({ example: true, required: false })
  @IsBoolean()
  @IsOptional()
  payOnDeliveryCardDebit?: boolean;

  @ApiProperty({ example: true, required: false })
  @IsBoolean()
  @IsOptional()
  payOnDeliveryCardCredit?: boolean;

  @ApiProperty({ example: true, required: false })
  @IsBoolean()
  @IsOptional()
  payOnDeliveryMealVoucher?: boolean;

  @ApiProperty({ example: true, required: false })
  @IsBoolean()
  @IsOptional()
  payOnDeliveryFoodVoucher?: boolean;

  @ApiProperty({ example: [], required: false })
  @IsOptional()
  @IsArray()
  paymentRules?: any;

  @ApiProperty({ example: '906795', required: false })
  @IsString()
  @IsOptional()
  vendizapAuthId?: string | null;

  @ApiProperty({ example: 'GHMla7Nebr#uITLn0jA9tCy?FJx%UBh1', required: false })
  @IsString()
  @IsOptional()
  vendizapAuthSecret?: string | null;

  // Uber Direct
  @ApiProperty({ example: false, required: false })
  @IsBoolean()
  @IsOptional()
  uberDirectEnabled?: boolean;

  @ApiProperty({ example: false, required: false })
  @IsBoolean()
  @IsOptional()
  uberDirectAutoDispatch?: boolean;

  @ApiProperty({ example: 'client_id_here', required: false })
  @IsString()
  @IsOptional()
  uberDirectClientId?: string | null;

  @ApiProperty({ example: 'client_secret_here', required: false })
  @IsString()
  @IsOptional()
  uberDirectClientSecret?: string | null;

  @ApiProperty({ example: 'customer_id_here', required: false })
  @IsString()
  @IsOptional()
  uberDirectCustomerId?: string | null;

  @ApiProperty({ example: 'sandbox', required: false })
  @IsString()
  @IsOptional()
  uberDirectEnvironment?: string;

  @ApiProperty({ example: 'Retirar no balcao', required: false })
  @IsString()
  @IsOptional()
  uberDirectPickupInstructions?: string | null;

  @ApiProperty({ example: '+5511999999999', required: false })
  @IsString()
  @IsOptional()
  uberDirectPickupPhone?: string | null;

  @ApiProperty({ example: 3, required: false })
  @IsOptional()
  uberDirectBatchSize?: number;

  @ApiProperty({ example: 45, required: false })
  @IsOptional()
  uberDirectMaxAngleDelta?: number;

  @IsOptional()
  uberDirectDispatchDelayMinutes?: number;

  @ApiProperty({ example: true, required: false })
  @IsBoolean()
  @IsOptional()
  autoHideOutOfStock?: boolean;

  @ApiProperty({
    example: true,
    required: false,
    description:
      'Padrão da loja para controle de estoque. Cada produto pode seguir, sempre controlar ou não controlar.',
  })
  @IsBoolean()
  @IsOptional()
  trackStockDefault?: boolean;

  @ApiProperty({ example: true, required: false })
  @IsBoolean()
  @IsOptional()
  enableStockAlertNotification?: boolean;

  @ApiProperty({ example: true, required: false })
  @IsBoolean()
  @IsOptional()
  showVariationsOnCard?: boolean;

  @ApiProperty({
    example: [{ id: 'g1', name: 'Sabor', items: [{ id: 'i1', label: 'Menta', imageUrl: '' }] }],
    required: false,
  })
  @IsArray()
  @IsOptional()
  searchFilters?: any[];

  @ApiProperty({ example: {}, required: false })
  @IsOptional()
  paymentGateways?: any;

  @ApiProperty({
    example: 'POD',
    enum: ['POD', 'FOOD', 'ACAI'],
    required: false,
  })
  @IsIn(['POD', 'FOOD', 'ACAI'])
  @IsOptional()
  businessType?: 'POD' | 'FOOD' | 'ACAI';

  @ApiProperty({ example: false, required: false })
  @IsBoolean()
  @IsOptional()
  forceDisableCustomizations?: boolean;
}
