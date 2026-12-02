import { Body, Controller, Get, Post, Param } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { GetPublicCourierRouteUseCase } from '../../domain/use-cases/get-public-courier-route.use-case';
import { StartPublicCourierRouteUseCase } from '../../domain/use-cases/start-public-courier-route.use-case';
import { AcceptPublicCourierRouteUseCase } from '../../domain/use-cases/accept-public-courier-route.use-case';
import { DeliverPublicRouteOrderUseCase } from '../../domain/use-cases/deliver-public-route-order.use-case';
import { AcceptPublicRouteDto, DeliverPublicRouteOrderDto } from '../dtos/public-route.dto';

@ApiTags('Public Courier Route')
@Controller('couriers/public-route')
export class PublicCourierRouteController {
  constructor(
    private readonly getPublicCourierRouteUseCase: GetPublicCourierRouteUseCase,
    private readonly startPublicCourierRouteUseCase: StartPublicCourierRouteUseCase,
    private readonly acceptPublicCourierRouteUseCase: AcceptPublicCourierRouteUseCase,
    private readonly deliverPublicRouteOrderUseCase: DeliverPublicRouteOrderUseCase,
  ) {}

  @Get(':token')
  async getPublicRoute(@Param('token') token: string) {
    return this.getPublicCourierRouteUseCase.execute(token);
  }

  /** Entrar na rota aberta com nome e telefone. */
  @Post(':token/accept')
  async acceptPublicRoute(@Param('token') token: string, @Body() body: AcceptPublicRouteDto) {
    return this.acceptPublicCourierRouteUseCase.execute(token, body);
  }

  /** Motoboy marca uma parada como entregue (não dá baixa no pagamento). */
  @Post(':token/deliver')
  async deliverOrder(@Param('token') token: string, @Body() body: DeliverPublicRouteOrderDto) {
    return this.deliverPublicRouteOrderUseCase.execute(token, body);
  }

  @Post(':token/start')
  async startPublicRoute(@Param('token') token: string) {
    return this.startPublicCourierRouteUseCase.execute(token);
  }
}
