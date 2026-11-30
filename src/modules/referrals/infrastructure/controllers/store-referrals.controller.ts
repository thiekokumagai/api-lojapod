import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ReferralsService } from '../../domain/referrals.service';
import { MyReferralLinkDto } from '../../application/dto/my-referral-link.dto';

@ApiTags('Store Referrals')
@Controller('store/referrals')
export class StoreReferralsController {
  constructor(private readonly referralsService: ReferralsService) {}

  @Get('program')
  async getProgram() {
    return this.referralsService.getPublicProgram();
  }

  @Get('validate')
  async validate(@Query('code') code?: string, @Query('phone') phone?: string) {
    return this.referralsService.validatePublicCode(code, phone);
  }

  @Post('my-link')
  async getMyLink(@Body() dto: MyReferralLinkDto) {
    return this.referralsService.getOrCreateMyLink(dto.phone);
  }
}
