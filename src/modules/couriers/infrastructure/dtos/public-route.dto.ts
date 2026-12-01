import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength, MinLength } from 'class-validator';

export class AcceptPublicRouteDto {
  @ApiProperty({ example: 'João Silva' })
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name: string;

  @ApiProperty({ example: '(66) 99999-0000' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(30)
  phone: string;
}

export class DeliverPublicRouteOrderDto {
  @ApiProperty({ example: 'uuid-do-pedido' })
  @IsString()
  @IsNotEmpty()
  orderId: string;
}
