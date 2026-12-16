import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsString,
  IsUUID,
  IsNotEmpty,
  IsNumber,
  Min,
  IsOptional,
  IsBoolean,
  IsInt,
  Max,
  MaxLength,
} from 'class-validator';
import { Transform } from 'class-transformer';

export class CreateProductDto {
  @ApiProperty({ example: 'Produto X' })
  @IsString()
  @IsNotEmpty()
  title: string;

  @ApiProperty({ example: 'uuid-da-categoria' })
  @IsUUID()
  categoryId: string;

  @ApiPropertyOptional({ example: 49.9 })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  price?: number;

  @ApiPropertyOptional({ example: 39.9 })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  promotionalPrice?: number;

  @ApiPropertyOptional({ example: 25.0 })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  costPrice?: number;

  @ApiPropertyOptional({ example: 'Descrição do produto' })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({ example: 'Descrição formatada do produto' })
  @IsOptional()
  @IsString()
  descriptionFormated?: string;

  @ApiPropertyOptional({ example: '2023-11-20T19:18:26.000Z' })
  @IsOptional()
  @IsString()
  createdAt?: string;

  @ApiPropertyOptional({ example: true })
  @IsBoolean()
  @IsOptional()
  isVisible?: boolean;

  @ApiPropertyOptional({ example: false })
  @IsBoolean()
  @IsOptional()
  isFeatured?: boolean;

    @ApiPropertyOptional({ example: false })
  @IsBoolean()
  @IsOptional()
  isCustomizable?: boolean;

  @ApiPropertyOptional({
    example: 2,
    nullable: true,
    description: 'Quantidade de pessoas que o produto serve (1 a 99)',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(99)
  servesCount?: number | null;

  @ApiPropertyOptional({
    example: '6 a 8',
    nullable: true,
    description:
      'Texto livre de quantas pessoas o produto serve (ex.: "6 a 8", "até 12"). Vazio vira null.',
  })
  @Transform(({ value }: { value: unknown }) => {
    if (value === null || value === undefined) return value;
    if (typeof value !== 'string') return value;
    const text = value.replace(/\s+/g, ' ').trim();
    return text ? text : null;
  })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  servesLabel?: string | null;

  @ApiPropertyOptional({
    example: false,
    description: 'Vendido por peso (só lojas FOOD/ACAI). Com ele ligado, price e costPrice são por kg.',
  })
  @IsOptional()
  @IsBoolean()
  isSoldByWeight?: boolean;

  @ApiPropertyOptional({
    example: 50,
    nullable: true,
    description: 'Tara padrão do recipiente em gramas (0 a 5000)',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(5000)
  tareWeightGrams?: number | null;

  @ApiPropertyOptional({
    example: null,
    nullable: true,
    description:
      'Controle de estoque do produto: null segue o padrão da loja, true sempre controla, false não controla (vende sem travar nem baixar estoque).',
  })
  @IsOptional()
  @IsBoolean()
  trackStock?: boolean | null;
}
