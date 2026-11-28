import { Controller, Get, Post, Param } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { GetPublicCourierRouteUseCase } from '../../domain/use-cases/get-public-courier-route.use-case';
import { StartPublicCourierRouteUseCase } from '../../domain/use-cases/start-public-courier-route.use-case';

@ApiTags('Public Courier Route')
@Controller('couriers/public-route')
export class PublicCourierRouteController {
  constructor(
    private readonly getPublicCourierRouteUseCase: GetPublicCourierRouteUseCase,
    private readonly startPublicCourierRouteUseCase: StartPublicCourierRouteUseCase,
  ) {}

  @Get(':token')
  async getPublicRoute(@Param('token') token: string) {
    return this.getPublicCourierRouteUseCase.execute(token);
  }

  @Post(':token/start')
  async startPublicRoute(@Param('token') token: string) {
    return this.startPublicCourierRouteUseCase.execute(token);
  }
}
