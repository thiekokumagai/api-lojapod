import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ServeStaticModule } from '@nestjs/serve-static';
import { join } from 'path';
import { PrismaModule } from '../prisma/prisma.module';

import { AuthModule } from './modules/auth/auth.module';
import { UsersModule } from './modules/users/users.module';
import { CategoriesModule } from './modules/categories/categories.module';
import { VariationsModule } from './modules/variations/variations.module';
import { ProductsModule } from './modules/products/products.module';
import { SettingsModule } from './modules/settings/settings.module';
import { OrdersModule } from './modules/orders/orders.module';
import { CashRegistersModule } from './modules/cash-registers/cash-registers.module';
import { CouponsModule } from './modules/coupons/coupons.module';
import { FixedCostsModule } from './modules/fixed-costs/fixed-costs.module';
import { InvestmentsModule } from './modules/investments/investments.module';
import { CouriersModule } from './modules/couriers/couriers.module';
import { DashboardModule } from './modules/dashboard/dashboard.module';
import { CustomersModule } from './modules/customers/customers.module';
import { PrintModule } from './modules/print/print.module';
import { EventsModule } from './modules/events/events.module';
import { ScaleModule } from './modules/scale/scale.module';
import { AnalyticsModule } from './modules/analytics/analytics.module';
import { TenantModule } from './modules/tenant/tenant.module';
import { StoresModule } from './modules/stores/stores.module';
import { ScheduleModule } from '@nestjs/schedule';
import { BillingModule } from './modules/billing/billing.module';
import { ImportsModule } from './modules/imports/imports.module';
import { StockNotificationsModule } from './modules/stock-notifications/stock-notifications.module';
import { LoyaltyModule } from './modules/loyalty/loyalty.module';
import { ReferralsModule } from './modules/referrals/referrals.module';
import { CombosModule } from './modules/combos/combos.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { OrderBumpsModule } from './modules/order-bumps/order-bumps.module';
import { CompositionsModule } from './modules/compositions/compositions.module';
import { UberModule } from './modules/uber/uber.module';
import { ReportsModule } from './modules/reports/reports.module';

@Module({
  imports: [
    ScheduleModule.forRoot(),
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    ServeStaticModule.forRoot({
      rootPath: join(__dirname, '..', 'public'),
      serveRoot: '/public',
    }),

    TenantModule,
    StoresModule,
    PrismaModule,
    AuthModule,
    UsersModule,
    CategoriesModule,
    VariationsModule,
    ProductsModule,
    CombosModule,
    SettingsModule,
    OrdersModule,
    PaymentsModule,
    CashRegistersModule,
    CouponsModule,
    FixedCostsModule,
    InvestmentsModule,
    CouriersModule,
    DashboardModule,
    CustomersModule,
    PrintModule,
    EventsModule,
    ScaleModule,
    AnalyticsModule,
    BillingModule,
    ImportsModule,
    StockNotificationsModule,
    LoyaltyModule,
    ReferralsModule,
    OrderBumpsModule,
    CompositionsModule,
    UberModule,
    ReportsModule,
  ],
})
export class AppModule {}
