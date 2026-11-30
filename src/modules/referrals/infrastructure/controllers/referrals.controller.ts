import {
  Body,
  Controller,
  Get,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../auth/infrastructure/guards/jwt-auth.guard';
import {
  RequirePermissions,
  RequireWritePermissions,
} from '../../../auth/infrastructure/decorators/permissions.decorator';
import { ReferralsService } from '../../domain/referrals.service';
import { UpdateReferralProgramDto } from '../../application/dto/update-referral-program.dto';
import { GetOrCreateCustomerReferralCodeDto } from '../../application/dto/get-or-create-customer-referral-code.dto';

@ApiTags('referrals')
@ApiBearerAuth('access-token')
@Controller('referrals')
@RequirePermissions('referrals', 'orders')
@RequireWritePermissions('referrals')
@UseGuards(JwtAuthGuard)
export class ReferralsController {
  constructor(private readonly referralsService: ReferralsService) {}

  @Get('program')
  async getProgram() {
    return this.referralsService.getProgram();
  }

  @Put('program')
  async updateProgram(@Body() dto: UpdateReferralProgramDto) {
    return this.referralsService.updateProgram(dto);
  }

  @Post('program')
  async saveProgram(@Body() dto: UpdateReferralProgramDto) {
    return this.referralsService.updateProgram(dto);
  }

  @Get()
  async listReferrals(
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.referralsService.listReferrals({
      status,
      search,
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Get('codes')
  async listCodes(@Query('search') search?: string) {
    return this.referralsService.listCodes(search);
  }

  @Post('codes/for-customer')
  @RequirePermissions('referrals', 'orders', 'customers')
  @RequireWritePermissions('referrals', 'customers')
  async getOrCreateCodeForCustomer(
    @Body() dto: GetOrCreateCustomerReferralCodeDto,
  ) {
    return this.referralsService.getOrCreateCodeForCustomer(
      dto.phone,
      dto.customerId,
    );
  }
}
