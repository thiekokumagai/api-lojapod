import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

export class GetOrCreateCustomerReferralCodeDto {
  @IsString()
  @IsNotEmpty({ message: 'Informe o telefone do cliente.' })
  @MaxLength(30)
  phone: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  customerId?: string;
}
