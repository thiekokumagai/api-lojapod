import { Module } from '@nestjs/common';
import { PrismaModule } from '../../../prisma/prisma.module';
import { TenantModule } from '../tenant/tenant.module';
import { ReferralsService } from './domain/referrals.service';
import { ReferralsController } from './infrastructure/controllers/referrals.controller';
import { StoreReferralsController } from './infrastructure/controllers/store-referrals.controller';

@Module({
  imports: [PrismaModule, TenantModule],
  controllers: [ReferralsController, StoreReferralsController],
  providers: [ReferralsService],
  exports: [ReferralsService],
})
export class ReferralsModule {}
