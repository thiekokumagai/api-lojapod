import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsOptional, IsUUID, ValidateNested } from 'class-validator';
import { JwtAuthGuard } from '../../../auth/infrastructure/guards/jwt-auth.guard';
import { RequirePermissions } from '../../../auth/infrastructure/decorators/permissions.decorator';
import { GetCourierSettlementUseCase } from '../../domain/use-cases/get-courier-settlement.use-case';
import { ReceiveCourierOrdersUseCase } from '../../domain/use-cases/receive-courier-orders.use-case';
import { ReturnOrderFromRouteUseCase } from '../../domain/use-cases/return-order-from-route.use-case';
import {
  SETTLEMENT_PAYMENT_METHODS,
  type SettlementPaymentMethod,
} from '../../../orders/domain/utils/settlement-payment';

class ReceiveCourierOrderItemDto {
  @IsUUID()
  orderId: string;

  @IsOptional()
  @IsIn(SETTLEMENT_PAYMENT_METHODS as unknown as string[], { message: 'Forma de pagamento inválida' })
  paymentMethod?: SettlementPaymentMethod;
}

class ReceiveCourierOrdersDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => ReceiveCourierOrderItemDto)
  items: ReceiveCourierOrderItemDto[];
}

type AuthRequest = Request & { user?: { storeId?: string; sub?: string } };

/**
 * Acerto do motoboy. Fica num controller próprio para liberar quem tem "Motoboys" OU "Caixa Atual"
 * (o controller de motoboys exige Motoboys/Mapa de Entregas para escrever).
 * Registrado ANTES do CouriersController no módulo: senão `GET /couriers/settlement` cairia em `GET /couriers/:id`.
 */
@ApiTags('Couriers')
@ApiBearerAuth('access-token')
@UseGuards(JwtAuthGuard)
@Controller('couriers/settlement')
@RequirePermissions('couriers', 'cash_current')
export class CourierSettlementController {
  constructor(
    private readonly getSettlementUseCase: GetCourierSettlementUseCase,
    private readonly receiveCourierOrdersUseCase: ReceiveCourierOrdersUseCase,
    private readonly returnOrderFromRouteUseCase: ReturnOrderFromRouteUseCase,
  ) {}

  @Get()
  async getSettlement(@Query('date') date?: string, @Query('courierId') courierId?: string) {
    return this.getSettlementUseCase.execute(date, courierId);
  }

  @Post('receive')
  @HttpCode(HttpStatus.OK)
  async receive(@Body() body: ReceiveCourierOrdersDto, @Req() req: AuthRequest) {
    return this.receiveCourierOrdersUseCase.execute({ items: body.items, storeId: req.user?.storeId });
  }

  /** "Voltou" pelo acerto (mesma ação do mapa), liberado também para quem tem Caixa Atual. */
  @Post('orders/:orderId/return')
  @HttpCode(HttpStatus.OK)
  async returnOrder(@Param('orderId') orderId: string, @Req() req: AuthRequest) {
    return this.returnOrderFromRouteUseCase.execute({ orderId, storeId: req.user?.storeId, actorId: req.user?.sub });
  }
}
