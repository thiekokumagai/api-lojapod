import { Module } from '@nestjs/common';
import { PrintGateway } from './print.gateway';
import { PrismaModule } from '../../../prisma/prisma.module';
import { LoyaltyModule } from '../loyalty/loyalty.module';

@Module({
  imports: [PrismaModule, LoyaltyModule],
  providers: [PrintGateway],
  exports: [PrintGateway],
})
export class PrintModule {}
