import { Module } from '@nestjs/common';
import { PrismaModule } from '../../../prisma/prisma.module';
import { LoyaltyModule } from '../loyalty/loyalty.module';
import { ReferralsModule } from '../referrals/referrals.module';
import { OrdersModule } from '../orders/orders.module';
import { CouriersController } from './infrastructure/controllers/couriers.controller';
import { CourierSettlementController } from './infrastructure/controllers/courier-settlement.controller';
import { PublicCourierRouteController } from './infrastructure/controllers/public-courier-route.controller';
import { CreateCourierUseCase } from './domain/use-cases/create-courier.use-case';
import { UpdateCourierUseCase } from './domain/use-cases/update-courier.use-case';
import { GetCouriersUseCase } from './domain/use-cases/get-couriers.use-case';
import { RegisterCourierFeeUseCase } from './domain/use-cases/register-courier-fee.use-case';
import { PayCourierUseCase } from './domain/use-cases/pay-courier.use-case';
import { GetCourierUseCase } from './domain/use-cases/get-courier.use-case';
import { DeleteCourierTransactionUseCase } from './domain/use-cases/delete-courier-transaction.use-case';
import { AdjustCourierFeeUseCase } from './domain/use-cases/adjust-courier-fee.use-case';
import { GetCourierRoutesUseCase } from './domain/use-cases/get-courier-routes.use-case';
import { ReturnOrderFromRouteUseCase } from './domain/use-cases/return-order-from-route.use-case';
import { GetCourierSettlementUseCase } from './domain/use-cases/get-courier-settlement.use-case';
import { ReceiveCourierOrdersUseCase } from './domain/use-cases/receive-courier-orders.use-case';
import { GetPublicCourierRouteUseCase } from './domain/use-cases/get-public-courier-route.use-case';
import { StartPublicCourierRouteUseCase } from './domain/use-cases/start-public-courier-route.use-case';
import { AcceptPublicCourierRouteUseCase } from './domain/use-cases/accept-public-courier-route.use-case';
import { DeliverPublicRouteOrderUseCase } from './domain/use-cases/deliver-public-route-order.use-case';
import { EditCourierRouteUseCase } from './domain/use-cases/edit-courier-route.use-case';

@Module({
  imports: [PrismaModule, LoyaltyModule, ReferralsModule, OrdersModule],
  // PublicCourierRouteController e CourierSettlementController primeiro para rotas específicas não caírem em :id
  controllers: [PublicCourierRouteController, CourierSettlementController, CouriersController],
  providers: [
    CreateCourierUseCase,
    UpdateCourierUseCase,
    GetCouriersUseCase,
    RegisterCourierFeeUseCase,
    PayCourierUseCase,
    GetCourierUseCase,
    DeleteCourierTransactionUseCase,
    AdjustCourierFeeUseCase,
    GetCourierRoutesUseCase,
    ReturnOrderFromRouteUseCase,
    GetCourierSettlementUseCase,
    ReceiveCourierOrdersUseCase,
    GetPublicCourierRouteUseCase,
    StartPublicCourierRouteUseCase,
    AcceptPublicCourierRouteUseCase,
    DeliverPublicRouteOrderUseCase,
    EditCourierRouteUseCase,
  ],
})
export class CouriersModule {}
