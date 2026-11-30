import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  Max,
  Min,
} from 'class-validator';

export const REFERRAL_DISCOUNT_TYPES = ['FIXED', 'PERCENT'] as const;

export class UpdateReferralProgramDto {
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsIn(REFERRAL_DISCOUNT_TYPES)
  referredDiscountType?: 'FIXED' | 'PERCENT';

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(10000)
  referredDiscountValue?: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(10000)
  referrerRewardValue?: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100000)
  minOrderValue?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1000)
  maxRewardsPerMonth?: number;
}
