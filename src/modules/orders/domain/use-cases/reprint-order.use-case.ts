import { Injectable, NotFoundException, Optional } from "@nestjs/common";
import { IOrdersRepository } from "../repositories/iorders.repository";
import { PrintGateway } from "../../../print/print.gateway";
import { TenantContextService } from "../../../tenant/tenant-context.service";
import { LoyaltyService } from "../../../loyalty/domain/loyalty.service";

@Injectable()
export class ReprintOrderUseCase {
  constructor(
    private readonly ordersRepository: IOrdersRepository,
    private readonly printGateway: PrintGateway,
    private readonly tenantContextService: TenantContextService,
    @Optional() private readonly loyaltyService?: LoyaltyService,
  ) {}

  async execute(id: string): Promise<void> {
    const order = await this.ordersRepository.findById(id);
    if (!order) {
      throw new NotFoundException(`Order with ID ${id} not found`);
    }

    const printStoreId = order.storeId || this.tenantContextService.getStoreId() || "1";
    const loyaltyStatus = this.loyaltyService?.getOrderLoyaltyStatus
      ? await this.loyaltyService.getOrderLoyaltyStatus(order.customerPhone, printStoreId, order)
      : null;

    this.printGateway.emitNovoPedido(printStoreId, { ...order, loyaltyStatus });
  }
}
