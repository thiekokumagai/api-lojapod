import { Injectable, NotFoundException, Optional } from '@nestjs/common';
import { IOrdersRepository } from '../repositories/iorders.repository';
import { Order } from '../entities/order.entity';
import { LoyaltyService } from '../../../loyalty/domain/loyalty.service';

@Injectable()
export class GetOrderDetailUseCase {
  constructor(
    private readonly ordersRepository: IOrdersRepository,
    @Optional() private readonly loyaltyService?: LoyaltyService,
  ) {}

  async execute(id: string): Promise<Order> {
    const order = await this.ordersRepository.findById(id);
    if (!order) {
      throw new NotFoundException(`Order with ID ${id} not found`);
    }
    order.loyaltyStatus = this.loyaltyService?.getOrderLoyaltyStatus
      ? await this.loyaltyService.getOrderLoyaltyStatus(order.customerPhone, order.storeId, order)
      : null;
    return order;
  }
}
