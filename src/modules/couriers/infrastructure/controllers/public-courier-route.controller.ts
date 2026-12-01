import { Body, Controller, Get, Headers, Post, Param } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { GetPublicCourierRouteUseCase } from '../../domain/use-cases/get-public-courier-route.use-case';
import { StartPublicCourierRouteUseCase } from '../../domain/use-cases/start-public-courier-route.use-case';
import { AcceptPublicCourierRouteUseCase } from '../../domain/use-cases/accept-public-courier-route.use-case';
import { DeliverPublicRouteOrderUseCase } from '../../domain/use-cases/deliver-public-route-order.use-case';
import { AcceptPublicRouteDto, DeliverPublicRouteOrderDto } from '../dtos/public-route.dto';
import type { CourierIdentityInput } from '../../domain/utils/public-route';

const COURIER_PHONE_HEADER = 'x-courier-phone';
const COURIER_NAME_HEADER = 'x-courier-name';

function readCourierIdentity(phone?: string, rawName?: string): CourierIdentityInput | null {
  if (!phone && !rawName) return null;
  let name = rawName;
  if (rawName) {
    try {
      name = decodeURIComponent(rawName);
    } catch {
      name = rawName;
    }
  }
  return { phone, name };
}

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
  async getPublicRoute(
    @Param('token') token: string,
    @Headers(COURIER_PHONE_HEADER) phone?: string,
    @Headers(COURIER_NAME_HEADER) name?: string,
  ) {
    return this.getPublicCourierRouteUseCase.execute(token, readCourierIdentity(phone, name));
  }

  /** Entrar na rota com nome e telefone (aceitar a rota aberta ou retomar num celular novo). */
  @Post(':token/accept')
  async acceptPublicRoute(@Param('token') token: string, @Body() body: AcceptPublicRouteDto) {
    return this.acceptPublicCourierRouteUseCase.execute(token, body);
  }

  /** Motoboy marca uma parada como entregue (não dá baixa no pagamento). */
  @Post(':token/deliver')
  async deliverOrder(
    @Param('token') token: string,
    @Headers(COURIER_PHONE_HEADER) phone: string | undefined,
    @Headers(COURIER_NAME_HEADER) name: string | undefined,
    @Body() body: DeliverPublicRouteOrderDto,
  ) {
    return this.deliverPublicRouteOrderUseCase.execute(token, {
      ...body,
      identity: readCourierIdentity(phone, name),
    });
  }

  @Post(':token/start')
  async startPublicRoute(
    @Param('token') token: string,
    @Headers(COURIER_PHONE_HEADER) phone?: string,
    @Headers(COURIER_NAME_HEADER) name?: string,
  ) {
    return this.startPublicCourierRouteUseCase.execute(token, readCourierIdentity(phone, name));
  }
}
