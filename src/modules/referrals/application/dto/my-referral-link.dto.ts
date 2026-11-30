import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class MyReferralLinkDto {
  @IsNotEmpty({ message: 'Telefone é obrigatório.' })
  @IsString()
  @MaxLength(30)
  phone: string;
}
