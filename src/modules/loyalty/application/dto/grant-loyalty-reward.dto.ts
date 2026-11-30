import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export class GrantLoyaltyRewardDto {
  @IsOptional()
  @IsIn(['REDEEM', 'COURTESY'])
  mode?: 'REDEEM' | 'COURTESY';

  @IsOptional()
  @IsString()
  @MaxLength(300)
  notes?: string;
}
