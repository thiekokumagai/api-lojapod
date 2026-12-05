import { Injectable } from '@nestjs/common';
import { resolveCustomizationExtraCost } from '../../../dashboard/domain/utils/sales-profit.util';
import { syncAffectedCombosAfterSale } from '../../../combos/domain/combo-out-of-stock';
import { isWeighedItem } from '../../domain/utils/weighted-item';
import { createStockTrackingResolver } from '../../../products/domain/utils/stock-tracking';
import { PrismaService } from '../../../../../prisma/prisma.service';
import { TenantContextService } from '../../../tenant/tenant-context.service';
import {
  Order,
  OrderStatus,
  PaymentStatus,
  CANNOT_CANCEL_COMPLETED_ORDER_MESSAGE,
  OrderItem,
} from '../../domain/entities/order.entity';
import {
  IOrdersRepository,
  OrderFilters,
  PaginatedOrders,
} from '../../domain/repositories/iorders.repository';

@Injectable()
export class PrismaOrdersRepository implements IOrdersRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContextService: TenantContextService,
  ) {}

  private mapToDomain(record: any): Order {
    return new Order({
      id: record.id,
      storeId: record.storeId,
      orderNumber: record.orderNumber,
      customerId: record.customerId,
      customerName: record.customerName,
      customerPhone: record.customerPhone,
      itemsTotal: Number(record.itemsTotal),
      freight: Number(record.freight),
      paymentDiscount: Number(record.paymentDiscount || 0),
      installmentSurcharge: Number(record.installmentSurcharge || 0),
      couponDiscount: Number(record.couponDiscount || 0),
      couponFreightDiscount: Number(record.couponFreightDiscount || 0),
      receiptDiscount: Number(record.receiptDiscount || 0),
      referralCodeUsed: record.referralCodeUsed ?? null,
      referralDiscount: Number(record.referralDiscount || 0),
      referralCreditUsed: Number(record.referralCreditUsed || 0),
      receiptSurcharge: Number(record.receiptSurcharge || 0),
      amountProvided: record.amountProvided
        ? Number(record.amountProvided)
        : null,
      changeAmount: record.changeAmount ? Number(record.changeAmount) : null,

      totalOrder: Number(record.totalOrder),
      totalReceived: Number(record.totalReceived),
      cardFee: Number(record.cardFee || 0),
      paymentType: record.paymentType,
      paymentMethod: record.paymentMethod,
      onlineGateway: record.onlineGateway ?? null,
      gatewayCheckoutUrl: record.gatewayCheckoutUrl ?? null,
      deliveryModality: record.deliveryModality || 'DELIVERY',
      pixKey: record.pixKey,
      street: record.street,
      number: record.number,
      neighborhood: record.neighborhood,
      city: record.city,
      state: record.state,
      cep: record.cep,
      complement: record.complement,
      observation: record.observation,
      couponId: record.couponId,
      coupon: record.coupon
        ? {
            title: record.coupon.title,
            type: record.coupon.type,
          }
        : null,
      courierTransactionId: record.courierTransactionId,
      courier: record.courierTransaction?.courier
        ? {
            id: record.courierTransaction.courier.id,
            name: record.courierTransaction.courier.name,
          }
        : null,
      loyaltyRedemption: record.loyaltyRedemption
        ? {
            id: record.loyaltyRedemption.id,
            rewardTitle: record.loyaltyRedemption.rewardTitle,
            rewardType: record.loyaltyRedemption.rewardType,
            status: record.loyaltyRedemption.status,
          }
        : null,
      status: record.status as OrderStatus,
      paymentStatus: record.paymentStatus as PaymentStatus,
      installments: record.installments,
      paymentDate: record.paymentDate,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      isPrinted: record.isPrinted,
      uberDeliveryId: record.uberDeliveryId,
      uberDeliveryStatus: record.uberDeliveryStatus,
      uberDeliveryFee: record.uberDeliveryFee
        ? Number(record.uberDeliveryFee)
        : null,
      uberTrackingUrl: record.uberTrackingUrl,
      uberBatchId: record.uberBatchId,
      items:
        record.items?.map((item: any) => {
          let imageUrl = undefined;
          if (item.product?.images?.length > 0) {
            const mainImage =
              item.product.images.find((img: any) => img.isMain) ||
              item.product.images[0];
            imageUrl = mainImage.url;
          } else if (item.combo?.imageUrl) {
            imageUrl = item.combo.imageUrl;
          } else if (item.comboSnapshot?.comboImageUrl) {
            imageUrl = item.comboSnapshot.comboImageUrl;
          }
          let costPrice = item.product?.costPrice
            ? Number(item.product.costPrice)
            : 0;
          // Por peso: costPrice do produto é por kg; o item (quantity 1) custa custo/kg × peso
          if (isWeighedItem(item)) {
            costPrice = Math.round(costPrice * Number(item.weightKg) * 100) / 100;
          }
          if (
            costPrice === 0 &&
            (item.isCombo || item.comboId || item.comboSnapshot)
          ) {
            if (
              item.comboSnapshot?.items &&
              Array.isArray(item.comboSnapshot.items)
            ) {
              costPrice = item.comboSnapshot.items.reduce(
                (acc: number, comp: any) => {
                  const compCost = Number(comp.productCostPrice || 0);
                  const compQty = Number(comp.quantity || 1);
                  return acc + compCost * compQty;
                },
                0,
              );
            }
            if (
              costPrice === 0 &&
              item.combo?.items &&
              Array.isArray(item.combo.items)
            ) {
              costPrice = item.combo.items.reduce((acc: number, ci: any) => {
                const compCost = ci.product?.costPrice
                  ? Number(ci.product.costPrice)
                  : 0;
                const compQty = Number(ci.quantity || 1);
                return acc + compCost * compQty;
              }, 0);
            }
          }
          return {
            id: item.id,
            orderId: item.orderId,
            productId: item.productId,
            productItemId: item.productItemId || null,
            productName: item.productName,
            price: Number(item.price),
            quantity: item.quantity,
            variation: item.variation || null,
            imageUrl,
            costPrice:
              item.isCombo || item.comboId || item.comboSnapshot
                ? costPrice
                : Math.round((costPrice + resolveCustomizationExtraCost(item.customizationSnapshot)) * 100) / 100,
            categoryName:
              item.product?.category?.title ||
              item.combo?.category?.title ||
              null,
            comboId: item.comboId || null,
            isCombo: item.isCombo || false,
            comboSnapshot: item.comboSnapshot || null,
            observation: item.observation || null,
            isCustomized: item.isCustomized || false,
            customizationSnapshot: item.customizationSnapshot || null,
            weightKg: item.weightKg !== null && item.weightKg !== undefined ? Number(item.weightKg) : null,
            unitPricePerKg:
              item.unitPricePerKg !== null && item.unitPricePerKg !== undefined ? Number(item.unitPricePerKg) : null,
            weightSource: item.weightSource ?? null,
            stockTracked: item.stockTracked !== false,
            isOrderBump: item.isOrderBump || false,
            orderBumpId: item.orderBumpId || null,
          };
        }) ?? [],
    });
  }

  async findMany(filters: OrderFilters): Promise<PaginatedOrders> {
    const where: any = {};
    const tenantStoreId = this.tenantContextService.getStoreId();
    if (tenantStoreId) {
      where.storeId = tenantStoreId;
    }

    if (filters.orderNumber) {
      const num = Number(filters.orderNumber);
      if (!isNaN(num) && num > 0 && num <= 2147483647) {
        where.orderNumber = num;
      }
    }

    if (filters.search) {
      where.OR = [
        { customerName: { contains: filters.search, mode: 'insensitive' } },
        { customerPhone: { contains: filters.search, mode: 'insensitive' } },
      ];

      const cleanSearch = filters.search.replace(/\D/g, '');
      if (cleanSearch.length > 0) {
        where.OR.push({
          customerPhone: { contains: cleanSearch, mode: 'insensitive' },
        });

        if (cleanSearch.length === 11) {
          const ddd = cleanSearch.substring(0, 2);
          const p1 = cleanSearch.substring(2, 7);
          const p2 = cleanSearch.substring(7);

          where.OR.push({
            customerPhone: {
              contains: `(${ddd}) ${p1}-${p2}`,
              mode: 'insensitive',
            },
          });
          where.OR.push({
            customerPhone: {
              contains: `(${ddd})${p1}-${p2}`,
              mode: 'insensitive',
            },
          });
          where.OR.push({
            customerPhone: {
              contains: `(${ddd}) ${p1}${p2}`,
              mode: 'insensitive',
            },
          });
          where.OR.push({
            customerPhone: {
              contains: `${ddd} ${p1}-${p2}`,
              mode: 'insensitive',
            },
          });
          where.OR.push({
            customerPhone: {
              contains: `(${ddd}) ${p1.substring(0, 1)} ${p1.substring(1)}-${p2}`,
              mode: 'insensitive',
            },
          });
        } else if (cleanSearch.length === 10) {
          const ddd = cleanSearch.substring(0, 2);
          const p1 = cleanSearch.substring(2, 6);
          const p2 = cleanSearch.substring(6);

          where.OR.push({
            customerPhone: {
              contains: `(${ddd}) ${p1}-${p2}`,
              mode: 'insensitive',
            },
          });
          where.OR.push({
            customerPhone: {
              contains: `(${ddd})${p1}-${p2}`,
              mode: 'insensitive',
            },
          });
          where.OR.push({
            customerPhone: {
              contains: `(${ddd}) ${p1}${p2}`,
              mode: 'insensitive',
            },
          });
        } else {
          let f1 = cleanSearch;
          if (cleanSearch.length >= 2)
            f1 =
              '(' +
              cleanSearch.substring(0, 2) +
              (cleanSearch.length > 2 ? ') ' + cleanSearch.substring(2) : '');
          if (cleanSearch.length >= 7)
            f1 = f1.substring(0, 10) + '-' + f1.substring(10);
          where.OR.push({
            customerPhone: { contains: f1, mode: 'insensitive' },
          });
        }
      }

      // Check if filters.search looks like an order number (safe 32-bit signed int limit check)
      const numSearch = Number(cleanSearch);
      if (!isNaN(numSearch) && numSearch > 0 && numSearch <= 2147483647) {
        where.OR.push({ orderNumber: numSearch });
      }
    }

    if (filters.status) {
      where.status = filters.status;
    }

    if (filters.paymentStatus) {
      where.paymentStatus = filters.paymentStatus;
      if (filters.paymentStatus === 'PENDING' && !where.status) {
        where.status = { not: 'CANCELLED' };
      }
    }

    if (filters.startDate || filters.endDate) {
      where.createdAt = {};
      if (filters.startDate) {
        where.createdAt.gte = new Date(filters.startDate);
      }
      if (filters.endDate) {
        where.createdAt.lte = new Date(filters.endDate);
      }
    }

    // Default pagination params
    const page = filters.page ? Math.max(1, Number(filters.page)) : 1;
    const limit = filters.limit ? Math.max(1, Number(filters.limit)) : 10;
    const skip = (page - 1) * limit;

    const total = await this.prisma.order.count({ where });

    const records = await this.prisma.order.findMany({
      where,
      include: {
        coupon: true,
        loyaltyRedemption: true,
        courierTransaction: {
          include: {
            courier: true,
          },
        },
        items: {
          include: {
            combo: {
              include: {
                category: true,
              },
            },
            product: {
              include: {
                images: {
                  orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
                },
                category: true,
              },
            },
          },
        },
      },
      orderBy: {
        createdAt: 'desc',
      },
      skip,
      take: limit,
    });

    const totalPages = Math.ceil(total / limit);

    return {
      data: records.map((record) => this.mapToDomain(record)),
      meta: {
        total,
        page,
        limit,
        totalPages,
      },
    };
  }

  async findPaidOrdersByPaymentDateRange(
    startDate: Date,
    endDate: Date,
  ): Promise<Order[]> {
    const records = await this.prisma.order.findMany({
      where: {
        paymentStatus: 'PAID',
        // Pedido pago e depois cancelado não conta como recebido (caixa e conferência do dia)
        status: { not: 'CANCELLED' },
        paymentDate: {
          gte: startDate,
          lte: endDate,
        },
      },
      include: {
        items: {
          include: {
            combo: {
              include: {
                category: true,
                items: {
                  include: {
                    product: true,
                  },
                },
              },
            },
            product: {
              include: {
                category: true,
              },
            },
          },
        },
      },
      orderBy: {
        paymentDate: 'desc',
      },
    });
    return records.map((record) => this.mapToDomain(record));
  }

  async findById(id: string, storeId?: string): Promise<Order | null> {
    const where: any = { id };
    if (storeId) {
      where.storeId = storeId;
    }
    const record = storeId
      ? await this.prisma.order.findFirst({
          where,
          include: {
            coupon: true,
            loyaltyRedemption: true,
            courierTransaction: {
              include: {
                courier: true,
              },
            },
            items: {
              include: {
                combo: {
                  include: {
                    category: true,
                  },
                },
                product: {
                  include: {
                    images: {
                      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
                    },
                    category: true,
                  },
                },
              },
            },
          },
        })
      : await this.prisma.order.findUnique({
          where: { id },
          include: {
            coupon: true,
            loyaltyRedemption: true,
            courierTransaction: {
              include: {
                courier: true,
              },
            },
            items: {
              include: {
                combo: {
                  include: {
                    category: true,
                  },
                },
                product: {
                  include: {
                    images: {
                      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
                    },
                    category: true,
                  },
                },
              },
            },
          },
        });

    if (!record) return null;
    return this.mapToDomain(record);
  }

  async updateStatus(id: string, status: OrderStatus): Promise<void> {
    await this.prisma.order.update({
      where: { id },
      data: { status },
    });
  }

  async save(order: Order): Promise<Order> {
    const payload = {
      storeId:
        order.storeId || this.tenantContextService.getStoreId() || undefined,
      customerId: order.customerId,
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      itemsTotal: order.itemsTotal,
      freight: order.freight,
      paymentDiscount: order.paymentDiscount,
      installmentSurcharge: order.installmentSurcharge,
      couponDiscount: order.couponDiscount,
      couponFreightDiscount: order.couponFreightDiscount,
      receiptDiscount: order.receiptDiscount,
          referralCodeUsed: order.referralCodeUsed ?? null,
          referralDiscount: order.referralDiscount ?? 0,
          referralCreditUsed: order.referralCreditUsed ?? 0,
      receiptSurcharge: order.receiptSurcharge,
      amountProvided: order.amountProvided,
      changeAmount: order.changeAmount,

      totalOrder: order.totalOrder,
      totalReceived: order.totalReceived,
      paymentType: order.paymentType,
      paymentMethod: order.paymentMethod,
      onlineGateway:
        order.onlineGateway !== undefined ? order.onlineGateway : undefined,
      deliveryModality: order.deliveryModality || 'DELIVERY',
      pixKey: order.pixKey,
      street: order.street,
      number: order.number,
      neighborhood: order.neighborhood,
      city: order.city,
      state: order.state,
      cep: order.cep,
      complement: order.complement,
      observation: order.observation,
      status: order.status,
      paymentStatus: order.paymentStatus,
      installments: order.installments,
      paymentDate: order.paymentDate,
      cardFee: order.cardFee,
      couponId: order.couponId || undefined,
      isPrinted: order.isPrinted || false,
      uberDeliveryId:
        order.uberDeliveryId !== undefined ? order.uberDeliveryId : undefined,
      uberDeliveryStatus:
        order.uberDeliveryStatus !== undefined
          ? order.uberDeliveryStatus
          : undefined,
      uberDeliveryFee:
        order.uberDeliveryFee !== undefined ? order.uberDeliveryFee : undefined,
      uberTrackingUrl:
        order.uberTrackingUrl !== undefined ? order.uberTrackingUrl : undefined,
      uberBatchId:
        order.uberBatchId !== undefined ? order.uberBatchId : undefined,
    };

    let record;
    if (order.id) {
      record = await this.prisma.order.update({
        where: { id: order.id },
        data: payload,
        include: {
          items: {
            include: {
              combo: {
                include: {
                  category: true,
                },
              },
              product: {
                include: {
                  images: {
                    orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
                  },
                  category: true,
                },
              },
            },
          },
        },
      });
    } else {
      record = await this.prisma.order.create({
        data: {
          ...payload,
          items: {
            create:
              order.items?.map((item) => ({
                productId: item.productId,
                productItemId: item.productItemId,
                productName: item.productName,
                price: item.price,
                quantity: item.quantity,
                variation: item.variation,
                  observation: typeof item.observation === 'string' && item.observation.trim() ? item.observation.trim().slice(0, 300) : null,
                comboId: item.comboId || null,
                isCombo: item.isCombo || false,
                comboSnapshot: item.comboSnapshot || undefined,
                isCustomized: item.isCustomized || false,
                customizationSnapshot: item.customizationSnapshot || undefined,
                ...weightColumns(item),
              })) ?? [],
          },
        } as any,
        include: {
          items: {
            include: {
              combo: {
                include: {
                  category: true,
                },
              },
              product: {
                include: {
                  images: {
                    orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
                  },
                  category: true,
                },
              },
            },
          },
        },
      });
    }

    return this.mapToDomain(record);
  }

  private async findProductItem(
    tx: any,
    productId: string,
    productItemId?: string | null,
    variation?: string | null,
    requiredQuantity: number = 1,
  ): Promise<any> {
    if (productItemId) {
      const item = await tx.productItem.findUnique({
        where: { id: productItemId },
        include: {
          options: {
            include: {
              option: true,
            },
          },
        },
      });
      if (item) return item;
    }

    const allItems = await tx.productItem.findMany({
      where: { productId },
      include: {
        options: {
          include: {
            option: true,
          },
        },
      },
    });

    if (allItems.length === 0) return null;

    // Se o produto possui apenas 1 item (produto simples sem variação), retorna ele
    if (
      allItems.length === 1 &&
      (!allItems[0].options || allItems[0].options.length === 0)
    ) {
      return allItems[0];
    }

    if (variation && variation.trim() !== '') {
      const targetVar = variation.trim().toLowerCase();
      const match = allItems.find((pi: any) => {
        const optValues = pi.options.map((o: any) =>
          o.option.value.trim().toLowerCase(),
        );
        const joinedLabel = optValues.join(' - ');
        return (
          joinedLabel === targetVar ||
          optValues.includes(targetVar) ||
          targetVar.includes(joinedLabel)
        );
      });
      if (match) return match;

      // Se foi solicitada uma variação específica mas não foi encontrada entre as opções existentes,
      // NUNCA fazer fallback para outra variação aleatória para não gerar divergência de estoque
      return null;
    }

    // Se não foi informada variação e há apenas 1 item cadastrado
    if (allItems.length === 1) {
      return allItems[0];
    }

    // Se há múltiplos itens/variações mas não foi informada variação, não assumir uma aleatória
    return null;
  }

  async saveWithStockDecrement(order: Order): Promise<Order> {
    const record = await this.prisma.$transaction(
      async (tx) => {
        const createdStockMovementIds: string[] = [];
        const touchedProductIds = new Set<string>();
        const soldComboIds = new Set<string>();
        const isTracked = createStockTrackingResolver(tx, order.storeId);
        if (order.items && order.items.length > 0) {
          for (const item of order.items) {
            if (item.isCombo || item.comboId) {
              // Lógica para item de COMBO
              const comboId = item.comboId || item.productId;
              const comboRecord = await tx.combo.findUnique({
                where: { id: comboId! },
                include: {
                  items: {
                    include: {
                      product: {
                        include: { items: true },
                      },
                      productItem: true,
                    },
                  },
                },
              });

              if (!comboRecord) {
                throw new Error(
                  `Combo "${item.productName}" não encontrado para baixa de estoque.`,
                );
              }

              // Para cada componente do combo, valida e decrementa estoque
              const snapshotItems = (item.comboSnapshot as any)?.items;
              const componentsToProcess =
                Array.isArray(snapshotItems) && snapshotItems.length > 0
                  ? snapshotItems
                  : comboRecord.items;

              for (const component of componentsToProcess) {
                const requiredQuantity =
                  (component.quantity || 1) * item.quantity;
                const productItem = await this.findProductItem(
                  tx,
                  component.productId,
                  component.productItemId,
                  component.variation,
                  requiredQuantity,
                );

                if (!productItem) {
                  throw new Error(
                    `Componente "${component.productName || 'Componente'}" do combo não possui estoque/variação cadastrada.`,
                  );
                }

                // Sem controle de estoque: não trava nem baixa; o snapshot guarda isso para cancelar/editar
                if (!(await isTracked(component.productId))) {
                  component.stockTracked = false;
                  continue;
                }
                delete component.stockTracked;

                if (productItem.stock < requiredQuantity) {
                  throw new Error(
                    `Estoque insuficiente para o componente "${component.productName || 'Componente'}" do combo "${comboRecord.name}". Disponível: ${productItem.stock}, Solicitado: ${requiredQuantity}`,
                  );
                }

                await tx.productItem.update({
                  where: { id: productItem.id },
                  data: {
                    stock: {
                      decrement: requiredQuantity,
                    },
                  },
                });

                const sm = await tx.stockMovement.create({
                  data: {
                    type: 'SUBTRACT',
                    quantity: requiredQuantity,
                    previousStock: productItem.stock,
                    newStock: productItem.stock - requiredQuantity,
                    observation: `Venda via combo "${comboRecord.name}" no pedido`,
                    productId: component.productId,
                    productItemId: productItem.id,
                  },
                });
                createdStockMovementIds.push(sm.id);

                // Verifica se o estoque do produto do componente zerou para aplicar autoHideOutOfStock
                const allCompItems = await tx.productItem.findMany({
                  where: { productId: component.productId },
                });
                if (component.productId) {
                  touchedProductIds.add(component.productId);
                }
                const totalCompStock = allCompItems.reduce(
                  (acc, curr) => acc + curr.stock,
                  0,
                );
                if (totalCompStock <= 0) {
                  let autoHide = true;
                  if (order.storeId) {
                    const settings = await tx.storeSettings.findFirst({
                      where: { storeId: order.storeId },
                      select: { autoHideOutOfStock: true },
                    });
                    if (settings && settings.autoHideOutOfStock === false) {
                      autoHide = false;
                    }
                  }
                  if (autoHide) {
                    await tx.product.update({
                      where: { id: component.productId },
                      data: { isVisible: false },
                    });
                  }
                }
              }

              // Incrementa totalSold no combo
              await tx.combo.update({
                where: { id: comboRecord.id },
                data: {
                  totalSold: { increment: item.quantity },
                },
              });
              soldComboIds.add(comboRecord.id);
            } else {
              // Lógica padrão para produtos convencionais
              item.stockTracked = true;
              if (!item.productId) {
                throw new Error(
                  `Item productName ${item.productName} must be linked to a productId`,
                );
              }

              // Vendido por peso: o estoque não é em unidades; não trava nem baixa
              if (isWeighedItem(item)) continue;

              const productItem = await this.findProductItem(
                tx,
                item.productId,
                item.productItemId,
                item.variation,
                item.quantity,
              );

              if (!productItem) {
                throw new Error(
                  `Estoque do produto ou variação de "${item.productName}" não cadastrado.`,
                );
              }

              // Sem controle de estoque: vende sem travar nem baixar (o lojista desativa à mão quando acabar)
              if (!(await isTracked(item.productId))) {
                item.stockTracked = false;
                item.productItemId = productItem.id;
                continue;
              }

              if (productItem.stock < item.quantity) {
                throw new Error(
                  `Estoque insuficiente para o item "${item.productName}". Disponível: ${productItem.stock}, Solicitado: ${item.quantity}`,
                );
              }

              await tx.productItem.update({
                where: { id: productItem.id },
                data: {
                  stock: {
                    decrement: item.quantity,
                  },
                },
              });

              const sm = await tx.stockMovement.create({
                data: {
                  type: 'SUBTRACT',
                  quantity: item.quantity,
                  previousStock: productItem.stock,
                  newStock: productItem.stock - item.quantity,
                  observation: `Venda via pedido`,
                  productId: item.productId,
                  productItemId: productItem.id,
                },
              });
              createdStockMovementIds.push(sm.id);

              // Check if total stock for this product is 0 or less, if so check storeSettings before disabling
              const allItems = await tx.productItem.findMany({
                where: { productId: item.productId },
              });
              const totalStock = allItems.reduce(
                (acc, curr) => acc + curr.stock,
                0,
              );
              if (totalStock <= 0) {
                let autoHide = true;
                if (order.storeId) {
                  const settings = await tx.storeSettings.findFirst({
                    where: { storeId: order.storeId },
                    select: { autoHideOutOfStock: true },
                  });
                  if (settings && settings.autoHideOutOfStock === false) {
                    autoHide = false;
                  }
                }
                if (autoHide) {
                  await tx.product.update({
                    where: { id: item.productId },
                    data: { isVisible: false },
                  });
                }
              }

              item.productItemId = productItem.id;
              touchedProductIds.add(item.productId);
            }
          }

          await syncAffectedCombosAfterSale(
            tx,
            order.storeId,
            touchedProductIds,
            soldComboIds,
          );
        }

        let customerIdToLink = order.customerId;

        if (!customerIdToLink && order.customerPhone) {
          let customer = await tx.customer.findFirst({
            where: {
              phone: order.customerPhone,
              storeId: order.storeId || null,
            },
          });

          if (customer?.isBlocked) {
            throw new Error(
              'Não foi possível finalizar o pedido. O telefone informado está bloqueado para compras.',
            );
          }

          if (!customer) {
            try {
              customer = await tx.customer.create({
                data: {
                  name: order.customerName,
                  phone: order.customerPhone,
                  storeId: order.storeId,
                },
              });
            } catch (e: any) {
              customer = await tx.customer.findFirst({
                where: {
                  phone: order.customerPhone,
                  storeId: order.storeId || null,
                },
              });
            }
          }
          if (customer) {
            customerIdToLink = customer.id;
          }
        }

        if (customerIdToLink) {
          if (order.customerPhone) {
            const existingWithPhone = await tx.customer.findFirst({
              where: {
                phone: order.customerPhone,
                storeId: order.storeId || null,
              },
            });
            if (
              existingWithPhone &&
              existingWithPhone.id !== customerIdToLink
            ) {
              throw new Error(
                'Este telefone já está cadastrado para outro cliente.',
              );
            }
          }
          await tx.customer.update({
            where: { id: customerIdToLink },
            data: {
              ...(order.customerName ? { name: order.customerName } : {}),
              ...(order.customerPhone ? { phone: order.customerPhone } : {}),
            },
          });
        }

        // Validação para cadastrar endereço novo por CEP e número
        if (customerIdToLink && order.cep) {
          const existingAddress = await tx.customerAddress.findFirst({
            where: {
              customerId: customerIdToLink,
              cep: order.cep,
              number: order.number,
            },
          });

          if (!existingAddress) {
            // Remove isDefault dos outros
            await tx.customerAddress.updateMany({
              where: { customerId: customerIdToLink },
              data: { isDefault: false },
            });

            // Cria o novo
            await tx.customerAddress.create({
              data: {
                customerId: customerIdToLink,
                street: order.street,
                number: order.number,
                neighborhood: order.neighborhood,
                city: order.city || '',
                state: order.state || '',
                cep: order.cep || '',
                complement: order.complement || '',
                isDefault: true,
              },
            });
          } else {
            // Atualiza para ser o padrão e atualiza os dados do endereço (rua, bairro, cidade, estado, complemento)
            await tx.customerAddress.updateMany({
              where: { customerId: customerIdToLink },
              data: { isDefault: false },
            });
            await tx.customerAddress.update({
              where: { id: existingAddress.id },
              data: {
                street: order.street,
                number: order.number,
                neighborhood: order.neighborhood,
                city: order.city || '',
                state: order.state || '',
                cep: order.cep || '',
                complement: order.complement || '',
                isDefault: true,
              },
            });
          }
        }

        const payload = {
          storeId:
            order.storeId ||
            this.tenantContextService.getStoreId() ||
            undefined,
          customerId: customerIdToLink,
          customerName: order.customerName,
          customerPhone: order.customerPhone,
          itemsTotal: order.itemsTotal,
          freight: order.freight,
          paymentDiscount: order.paymentDiscount,
          installmentSurcharge: order.installmentSurcharge,
          couponDiscount: order.couponDiscount,
          couponFreightDiscount: order.couponFreightDiscount,
          receiptDiscount: order.receiptDiscount,
          referralCodeUsed: order.referralCodeUsed ?? null,
          referralDiscount: order.referralDiscount ?? 0,
          referralCreditUsed: order.referralCreditUsed ?? 0,
          receiptSurcharge: order.receiptSurcharge,
          amountProvided: order.amountProvided,
          changeAmount: order.changeAmount,

          totalOrder: order.totalOrder,
          totalReceived: order.totalReceived,
          paymentType: order.paymentType,
          paymentMethod: order.paymentMethod,
          onlineGateway:
            order.onlineGateway !== undefined ? order.onlineGateway : undefined,
          deliveryModality: order.deliveryModality || 'DELIVERY',
          pixKey: order.pixKey,
          street: order.street,
          number: order.number,
          neighborhood: order.neighborhood,
          city: order.city,
          state: order.state,
          cep: order.cep,
          complement: order.complement,
          observation: order.observation,
          status: order.status,
          paymentStatus: order.paymentStatus,
          installments: order.installments,
          paymentDate: order.paymentDate,
          cardFee: order.cardFee,
          couponId: order.couponId || undefined,
          courierTransactionId: order.courierTransactionId || undefined,
          isPrinted: order.isPrinted || false,
          uberDeliveryId:
            order.uberDeliveryId !== undefined
              ? order.uberDeliveryId
              : undefined,
          uberDeliveryStatus:
            order.uberDeliveryStatus !== undefined
              ? order.uberDeliveryStatus
              : undefined,
          uberDeliveryFee:
            order.uberDeliveryFee !== undefined
              ? order.uberDeliveryFee
              : undefined,
          uberTrackingUrl:
            order.uberTrackingUrl !== undefined
              ? order.uberTrackingUrl
              : undefined,
          uberBatchId:
            order.uberBatchId !== undefined ? order.uberBatchId : undefined,
        };

        const createdOrder = await tx.order.create({
          data: {
            ...payload,
            items: {
              create:
                order.items?.map((item) => ({
                  productId: item.productId,
                  productItemId: item.productItemId,
                  productName: item.productName,
                  price: item.price,
                  quantity: item.quantity,
                  variation: item.variation,
                  observation: typeof item.observation === 'string' && item.observation.trim() ? item.observation.trim().slice(0, 300) : null,
                  comboId: item.comboId || null,
                  isCombo: item.isCombo || false,
                  comboSnapshot: item.comboSnapshot || undefined,
                  isCustomized: item.isCustomized || false,
                  customizationSnapshot:
                    item.customizationSnapshot || undefined,
                  ...weightColumns(item),
                  stockTracked: item.stockTracked !== false,
                  isOrderBump: (item as any).isOrderBump || false,
                  orderBumpId: (item as any).orderBumpId || null,
                })) ?? [],
            },
          } as any,
          include: {
            items: {
              include: {
                combo: {
                  include: {
                    category: true,
                  },
                },
                product: {
                  include: {
                    images: {
                      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
                    },
                    category: true,
                  },
                },
              },
            },
          },
        });

        if (createdStockMovementIds.length > 0) {
          await tx.stockMovement.updateMany({
            where: { id: { in: createdStockMovementIds } },
            data: {
              observation: `Venda via pedido #${createdOrder.orderNumber}`,
            },
          });
        }

        // Incrementar métricas de conversão e faturamento das regras de Order Bump
        if (order.items && order.items.length > 0) {
          for (const item of order.items) {
            const bumpId = (item as any).orderBumpId;
            if (bumpId && ((item as any).isOrderBump || (item as any).isBump)) {
              const itemRevenue =
                (Number(item.price) || 0) * (Number(item.quantity) || 1);
              await (tx as any).orderBump
                .update({
                  where: { id: bumpId },
                  data: {
                    conversionsCount: { increment: 1 },
                    totalRevenue: { increment: itemRevenue },
                  },
                })
                .catch((err: any) =>
                  console.error(
                    'Erro ao registrar conversão no order bump:',
                    err,
                  ),
                );
            }
          }
        }

        return createdOrder;
      },
      {
        maxWait: 15000,
        timeout: 30000,
      },
    );

    return this.mapToDomain(record);
  }

  async updateWithStockAdjustment(id: string, order: Order): Promise<Order> {
    const record = await this.prisma.$transaction(
      async (tx) => {
        const existingOrder = await tx.order.findUnique({
          where: { id },
          include: { items: true },
        });

        if (!existingOrder) throw new Error(`Order with ID ${id} not found`);

        const isTracked = createStockTrackingResolver(
          tx,
          existingOrder.storeId || order.storeId,
        );

        // 1. Restaurar o estoque dos itens antigos
        for (const oldItem of existingOrder.items) {
          if (oldItem.isCombo || oldItem.comboId || oldItem.comboSnapshot) {
            const snapshot = oldItem.comboSnapshot as any;
            const components = snapshot?.items || [];

            for (const comp of components) {
              // Componente sem controle de estoque na venda: não há o que devolver
              if (comp.stockTracked === false) continue;
              const returnQuantity = (comp.quantity || 1) * oldItem.quantity;
              let productItem: any;
              if (comp.productItemId) {
                productItem = await tx.productItem.findUnique({
                  where: { id: comp.productItemId },
                });
              } else if (comp.productId) {
                productItem = await tx.productItem.findFirst({
                  where: { productId: comp.productId },
                });
              }

              if (productItem) {
                await tx.productItem.update({
                  where: { id: productItem.id },
                  data: { stock: { increment: returnQuantity } },
                });

                await tx.stockMovement.create({
                  data: {
                    type: 'ADD',
                    quantity: returnQuantity,
                    previousStock: productItem.stock,
                    newStock: productItem.stock + returnQuantity,
                    observation: `Restaurado por edição do pedido #${existingOrder.orderNumber} (Combo: ${oldItem.productName})`,
                    productId: comp.productId,
                    productItemId: productItem.id,
                  },
                });

                if (comp.productId) {
                  await tx.product.update({
                    where: { id: comp.productId },
                    data: { isVisible: true },
                  });
                }
              }
            }

            if (oldItem.comboId) {
              try {
                await tx.combo.update({
                  where: { id: oldItem.comboId },
                  data: { totalSold: { decrement: oldItem.quantity } },
                });
              } catch (err) {}
            }
          } else if (
            oldItem.productId &&
            !isWeighedItem(oldItem) &&
            oldItem.stockTracked !== false
          ) {
            const productItem = await this.findProductItem(
              tx,
              oldItem.productId,
              oldItem.productItemId,
              oldItem.variation,
              oldItem.quantity,
            );

            if (productItem) {
              await tx.productItem.update({
                where: { id: productItem.id },
                data: { stock: { increment: oldItem.quantity } },
              });
              await tx.stockMovement.create({
                data: {
                  type: 'ADD',
                  quantity: oldItem.quantity,
                  previousStock: productItem.stock,
                  newStock: productItem.stock + oldItem.quantity,
                  observation: `Restaurado por edição do pedido #${existingOrder.orderNumber}`,
                  productId: oldItem.productId,
                  productItemId: productItem.id,
                },
              });
              await tx.product.update({
                where: { id: oldItem.productId },
                data: { isVisible: true },
              });
            }
          }
        }

        // 2. Deletar itens antigos
        await tx.orderItem.deleteMany({
          where: { orderId: id },
        });

        // 3. Decrementar estoque dos novos itens
        const touchedProductIds = new Set<string>();
        const soldComboIds = new Set<string>();
        if (order.items && order.items.length > 0) {
          for (const item of order.items) {
            if (item.isCombo || item.comboId) {
              const comboId = item.comboId || item.productId;
              const comboRecord = await tx.combo.findUnique({
                where: { id: comboId! },
                include: {
                  items: {
                    include: {
                      product: { include: { items: true } },
                      productItem: true,
                    },
                  },
                },
              });

              if (!comboRecord) {
                throw new Error(
                  `Combo "${item.productName}" não encontrado para baixa de estoque.`,
                );
              }

              const snapshotItems = (item.comboSnapshot as any)?.items;
              const componentsToProcess =
                Array.isArray(snapshotItems) && snapshotItems.length > 0
                  ? snapshotItems
                  : comboRecord.items;

              for (const component of componentsToProcess) {
                const requiredQuantity =
                  (component.quantity || 1) * item.quantity;
                const productItem = await this.findProductItem(
                  tx,
                  component.productId,
                  component.productItemId,
                  component.variation,
                  requiredQuantity,
                );

                if (!productItem) {
                  throw new Error(
                    `Componente "${component.productName || 'Componente'}" do combo não possui estoque/variação cadastrada.`,
                  );
                }

                // Recalcula sempre: o snapshot editado pode trazer a marca da venda anterior
                if (!(await isTracked(component.productId))) {
                  component.stockTracked = false;
                  continue;
                }
                delete component.stockTracked;

                if (productItem.stock < requiredQuantity) {
                  throw new Error(
                    `Estoque insuficiente para o componente "${component.productName || 'Componente'}" do combo "${comboRecord.name}". Disponível: ${productItem.stock}, Solicitado: ${requiredQuantity}`,
                  );
                }

                await tx.productItem.update({
                  where: { id: productItem.id },
                  data: { stock: { decrement: requiredQuantity } },
                });

                await tx.stockMovement.create({
                  data: {
                    type: 'SUBTRACT',
                    quantity: requiredQuantity,
                    previousStock: productItem.stock,
                    newStock: productItem.stock - requiredQuantity,
                    observation: `Venda via combo "${comboRecord.name}" na edição do pedido #${existingOrder.orderNumber}`,
                    productId: component.productId,
                    productItemId: productItem.id,
                  },
                });

                const allCompItems = await tx.productItem.findMany({
                  where: { productId: component.productId },
                });
                if (component.productId) {
                  touchedProductIds.add(component.productId);
                }
                const totalCompStock = allCompItems.reduce(
                  (acc, curr) => acc + curr.stock,
                  0,
                );
                if (totalCompStock <= 0) {
                  let autoHide = true;
                  const targetStoreId = existingOrder.storeId || order.storeId;
                  if (targetStoreId) {
                    const settings = await tx.storeSettings.findFirst({
                      where: { storeId: targetStoreId },
                      select: { autoHideOutOfStock: true },
                    });
                    if (settings && settings.autoHideOutOfStock === false) {
                      autoHide = false;
                    }
                  }
                  if (autoHide) {
                    await tx.product.update({
                      where: { id: component.productId },
                      data: { isVisible: false },
                    });
                  }
                }
              }

              await tx.combo.update({
                where: { id: comboRecord.id },
                data: { totalSold: { increment: item.quantity } },
              });
              soldComboIds.add(comboRecord.id);
            } else {
              item.stockTracked = true;
              if (!item.productId)
                throw new Error(`Item must be linked to a productId`);

              // Vendido por peso: o estoque não é em unidades; não trava nem baixa
              if (isWeighedItem(item)) continue;

              const productItem = await this.findProductItem(
                tx,
                item.productId,
                item.productItemId,
                item.variation,
                item.quantity,
              );

              if (!productItem)
                throw new Error(
                  `Estoque do produto "${item.productName}" não cadastrado.`,
                );

              // Sem controle de estoque: vende sem travar nem baixar
              if (!(await isTracked(item.productId))) {
                item.stockTracked = false;
                item.productItemId = productItem.id;
                continue;
              }

              if (productItem.stock < item.quantity)
                throw new Error(
                  `Estoque insuficiente para "${item.productName}". Disponível: ${productItem.stock}, Solicitado: ${item.quantity}`,
                );

              await tx.productItem.update({
                where: { id: productItem.id },
                data: { stock: { decrement: item.quantity } },
              });

              await tx.stockMovement.create({
                data: {
                  type: 'SUBTRACT',
                  quantity: item.quantity,
                  previousStock: productItem.stock,
                  newStock: productItem.stock - item.quantity,
                  observation: `Venda via edição do pedido #${existingOrder.orderNumber}`,
                  productId: item.productId,
                  productItemId: productItem.id,
                },
              });

              const allItems = await tx.productItem.findMany({
                where: { productId: item.productId },
              });
              const totalStock = allItems.reduce(
                (acc, curr) => acc + curr.stock,
                0,
              );
              if (totalStock <= 0) {
                let autoHide = true;
                const targetStoreId = existingOrder.storeId || order.storeId;
                if (targetStoreId) {
                  const settings = await tx.storeSettings.findFirst({
                    where: { storeId: targetStoreId },
                    select: { autoHideOutOfStock: true },
                  });
                  if (settings && settings.autoHideOutOfStock === false) {
                    autoHide = false;
                  }
                }
                if (autoHide) {
                  await tx.product.update({
                    where: { id: item.productId },
                    data: { isVisible: false },
                  });
                }
              }

              item.productItemId = productItem.id;
              touchedProductIds.add(item.productId);
            }
          }

          await syncAffectedCombosAfterSale(
            tx,
            existingOrder.storeId || order.storeId,
            touchedProductIds,
            soldComboIds,
          );
        }

        // 4. Atualizar o pedido e criar os novos itens
        const customerIdToLink = order.customerId;

        if (customerIdToLink) {
          if (order.customerPhone) {
            const existingWithPhone = await tx.customer.findFirst({
              where: {
                phone: order.customerPhone,
                storeId: order.storeId || null,
              },
            });
            if (
              existingWithPhone &&
              existingWithPhone.id !== customerIdToLink
            ) {
              throw new Error(
                'Este telefone já está cadastrado para outro cliente.',
              );
            }
          }
          await tx.customer.update({
            where: { id: customerIdToLink },
            data: {
              ...(order.customerName ? { name: order.customerName } : {}),
              ...(order.customerPhone ? { phone: order.customerPhone } : {}),
            },
          });
        }
        const payload = {
          storeId:
            order.storeId ||
            this.tenantContextService.getStoreId() ||
            undefined,
          customerName: order.customerName,
          customerPhone: order.customerPhone,
          customerId: customerIdToLink || undefined,
          itemsTotal: order.itemsTotal,
          freight: order.freight,
          paymentDiscount: order.paymentDiscount,
          installmentSurcharge: order.installmentSurcharge,
          couponDiscount: order.couponDiscount,
          couponFreightDiscount: order.couponFreightDiscount,
          receiptDiscount: order.receiptDiscount,
          referralCodeUsed: order.referralCodeUsed ?? null,
          referralDiscount: order.referralDiscount ?? 0,
          referralCreditUsed: order.referralCreditUsed ?? 0,
          receiptSurcharge: order.receiptSurcharge,
          amountProvided: order.amountProvided,
          changeAmount: order.changeAmount,

          totalOrder: order.totalOrder,
          totalReceived: order.totalReceived,
          paymentType: order.paymentType,
          paymentMethod: order.paymentMethod,
          onlineGateway:
            order.onlineGateway !== undefined ? order.onlineGateway : undefined,
          deliveryModality: order.deliveryModality || 'DELIVERY',
          pixKey: order.pixKey,
          street: order.street,
          number: order.number,
          neighborhood: order.neighborhood,
          city: order.city,
          state: order.state,
          cep: order.cep,
          complement: order.complement,
          observation: order.observation,
          status: order.status,
          paymentStatus: order.paymentStatus,
          installments: order.installments,
          paymentDate: order.paymentDate,
          cardFee: order.cardFee,
          couponId: order.couponId || undefined,
          courierTransactionId: order.courierTransactionId || undefined,
          isPrinted: order.isPrinted || false,
          uberDeliveryId:
            order.uberDeliveryId !== undefined
              ? order.uberDeliveryId
              : undefined,
          uberDeliveryStatus:
            order.uberDeliveryStatus !== undefined
              ? order.uberDeliveryStatus
              : undefined,
          uberDeliveryFee:
            order.uberDeliveryFee !== undefined
              ? order.uberDeliveryFee
              : undefined,
          uberTrackingUrl:
            order.uberTrackingUrl !== undefined
              ? order.uberTrackingUrl
              : undefined,
          uberBatchId:
            order.uberBatchId !== undefined ? order.uberBatchId : undefined,
        };

        const updatedOrder = await tx.order.update({
          where: { id },
          data: {
            ...payload,
            items: {
              create:
                order.items?.map((item) => ({
                  productId: item.productId,
                  productItemId: item.productItemId,
                  productName: item.productName,
                  price: item.price,
                  quantity: item.quantity,
                  variation: item.variation,
                  observation: typeof item.observation === 'string' && item.observation.trim() ? item.observation.trim().slice(0, 300) : null,
                  comboId: item.comboId || null,
                  isCombo: item.isCombo || false,
                  comboSnapshot: item.comboSnapshot || undefined,
                  isCustomized: item.isCustomized || false,
                  customizationSnapshot:
                    item.customizationSnapshot || undefined,
                  ...weightColumns(item),
                  stockTracked: item.stockTracked !== false,
                })) ?? [],
            },
          },
          include: {
            items: {
              include: {
                combo: true,
                product: {
                  include: {
                    images: {
                      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
                    },
                    category: true,
                  },
                },
              },
            },
          },
        });

        if (customerIdToLink && order.cep) {
          const existingAddress = await tx.customerAddress.findFirst({
            where: {
              customerId: customerIdToLink,
              cep: order.cep,
              number: order.number,
            },
          });

          if (!existingAddress) {
            await tx.customerAddress.updateMany({
              where: { customerId: customerIdToLink },
              data: { isDefault: false },
            });
            await tx.customerAddress.create({
              data: {
                customerId: customerIdToLink,
                street: order.street,
                number: order.number,
                neighborhood: order.neighborhood,
                city: order.city || '',
                state: order.state || '',
                cep: order.cep || '',
                complement: order.complement || '',
                isDefault: true,
              },
            });
          } else {
            await tx.customerAddress.updateMany({
              where: { customerId: customerIdToLink },
              data: { isDefault: false },
            });
            await tx.customerAddress.update({
              where: { id: existingAddress.id },
              data: {
                street: order.street,
                number: order.number,
                neighborhood: order.neighborhood,
                city: order.city || '',
                state: order.state || '',
                cep: order.cep || '',
                complement: order.complement || '',
                isDefault: true,
              },
            });
          }
        }

        return updatedOrder;
      },
      { maxWait: 15000, timeout: 30000 },
    );

    return this.mapToDomain(record);
  }

  async cancelAndRestoreStock(id: string): Promise<Order> {
    const record = await this.prisma.$transaction(
      async (tx) => {
        const orderRecord = await tx.order.findUnique({
          where: { id },
          include: {
            items: true,
          },
        });

        if (!orderRecord) {
          throw new Error(`Order with ID ${id} not found`);
        }

        if (orderRecord.status === 'CANCELLED') {
          throw new Error('Este pedido já está cancelado.');
        }

        if (orderRecord.status === 'COMPLETED') {
          throw new Error(CANNOT_CANCEL_COMPLETED_ORDER_MESSAGE);
        }

        for (const item of orderRecord.items) {
          if (item.isCombo || item.comboId || item.comboSnapshot) {
            // Devolução de estoque dos componentes do combo
            const snapshot = item.comboSnapshot as any;
            const components = snapshot?.items || [];

            for (const comp of components) {
              // Componente sem controle de estoque na venda: não há o que devolver
              if (comp.stockTracked === false) continue;
              const returnQuantity = (comp.quantity || 1) * item.quantity;
              let productItem: any;
              if (comp.productItemId) {
                productItem = await tx.productItem.findUnique({
                  where: { id: comp.productItemId },
                });
              } else if (comp.productId) {
                productItem = await tx.productItem.findFirst({
                  where: { productId: comp.productId },
                });
              }

              if (productItem) {
                await tx.productItem.update({
                  where: { id: productItem.id },
                  data: {
                    stock: { increment: returnQuantity },
                  },
                });

                await tx.stockMovement.create({
                  data: {
                    type: 'ADD',
                    quantity: returnQuantity,
                    previousStock: productItem.stock,
                    newStock: productItem.stock + returnQuantity,
                    observation: `Cancelamento do pedido #${orderRecord.orderNumber} (Combo: ${item.productName})`,
                    productId: comp.productId,
                    productItemId: productItem.id,
                  },
                });

                if (comp.productId) {
                  await tx.product.update({
                    where: { id: comp.productId },
                    data: { isVisible: true },
                  });
                }
              }
            }

            // Decrementa totalSold do combo se ele ainda existir
            if (item.comboId) {
              try {
                await tx.combo.update({
                  where: { id: item.comboId },
                  data: { totalSold: { decrement: item.quantity } },
                });
              } catch (err) {
                // Ignora se o combo já tiver sido excluído
              }
            }
          } else if (
            item.productId &&
            !isWeighedItem(item) &&
            item.stockTracked !== false
          ) {
            let productItem: any;
            if (item.productItemId) {
              productItem = await tx.productItem.findUnique({
                where: { id: item.productItemId },
              });
            }
            if (!productItem) {
              productItem = await this.findProductItem(
                tx,
                item.productId,
                null,
                item.variation,
                item.quantity,
              );
            }
            if (!productItem) {
              productItem = await tx.productItem.findFirst({
                where: { productId: item.productId },
              });
            }

            if (productItem) {
              await tx.productItem.update({
                where: { id: productItem.id },
                data: {
                  stock: {
                    increment: item.quantity,
                  },
                },
              });

              await tx.stockMovement.create({
                data: {
                  type: 'ADD',
                  quantity: item.quantity,
                  previousStock: productItem.stock,
                  newStock: productItem.stock + item.quantity,
                  observation: `Cancelamento do pedido #${orderRecord.orderNumber}`,
                  productId: item.productId,
                  productItemId: productItem.id,
                },
              });

              await tx.product.update({
                where: { id: item.productId },
                data: { isVisible: true },
              });
            }
          }
        }

        const updatedOrder = await tx.order.update({
          where: { id },
          data: {
            status: 'CANCELLED',
          },
          include: {
            items: true,
          },
        });

        return updatedOrder;
      },
      {
        maxWait: 15000,
        timeout: 30000,
      },
    );

    return this.mapToDomain(record);
  }

  async recoverAndDecrementStock(
    id: string,
    newStatus: OrderStatus,
  ): Promise<Order> {
    const record = await this.prisma.$transaction(
      async (tx) => {
        const orderRecord = await tx.order.findUnique({
          where: { id },
          include: { items: true },
        });

        if (!orderRecord) {
          throw new Error(`Order with ID ${id} not found`);
        }

        if (orderRecord.status !== 'CANCELLED') {
          throw new Error('Order is not cancelled, cannot recover');
        }

        const touchedProductIds = new Set<string>();
        const soldComboIds = new Set<string>();

        for (const item of orderRecord.items) {
          if (item.isCombo || item.comboId || item.comboSnapshot) {
            const snapshot = item.comboSnapshot as any;
            const components = snapshot?.items || [];

            for (const comp of components) {
              // Componente que não baixou estoque na venda não baixa na recuperação
              if (comp.stockTracked === false) continue;
              const requiredQuantity = (comp.quantity || 1) * item.quantity;
              let productItem: any;
              if (comp.productItemId) {
                productItem = await tx.productItem.findUnique({
                  where: { id: comp.productItemId },
                });
              } else if (comp.productId) {
                productItem = await tx.productItem.findFirst({
                  where: { productId: comp.productId },
                });
              }

              if (productItem) {
                if (productItem.stock < requiredQuantity) {
                  throw new Error(
                    `Estoque insuficiente para recuperação do componente "${comp.productName || 'Componente'}" do combo "${item.productName}". Disponível: ${productItem.stock}, Solicitado: ${requiredQuantity}`,
                  );
                }

                await tx.productItem.update({
                  where: { id: productItem.id },
                  data: {
                    stock: {
                      decrement: requiredQuantity,
                    },
                  },
                });

                await tx.stockMovement.create({
                  data: {
                    type: 'SUBTRACT',
                    quantity: requiredQuantity,
                    previousStock: productItem.stock,
                    newStock: productItem.stock - requiredQuantity,
                    observation: `Recuperação do pedido #${orderRecord.orderNumber} (Combo: ${item.productName})`,
                    productId: comp.productId,
                    productItemId: productItem.id,
                  },
                });

                const allCompItems = await tx.productItem.findMany({
                  where: { productId: comp.productId },
                });
                if (comp.productId) {
                  touchedProductIds.add(comp.productId);
                }
                const currentTotalStock = allCompItems.reduce(
                  (acc, curr) => acc + curr.stock,
                  0,
                );
                if (currentTotalStock <= 0) {
                  let autoHide = true;
                  if (orderRecord.storeId) {
                    const settings = await tx.storeSettings.findFirst({
                      where: { storeId: orderRecord.storeId },
                      select: { autoHideOutOfStock: true },
                    });
                    if (settings && settings.autoHideOutOfStock === false) {
                      autoHide = false;
                    }
                  }
                  if (autoHide && comp.productId) {
                    await tx.product.update({
                      where: { id: comp.productId },
                      data: { isVisible: false },
                    });
                  }
                }
              }
            }

            if (item.comboId) {
              try {
                await tx.combo.update({
                  where: { id: item.comboId },
                  data: { totalSold: { increment: item.quantity } },
                });
                soldComboIds.add(item.comboId);
              } catch (err) {}
            }
          } else if (
            item.productId &&
            !isWeighedItem(item) &&
            item.stockTracked !== false
          ) {
            let productItem: any;
            if (item.productItemId) {
              productItem = await tx.productItem.findUnique({
                where: { id: item.productItemId },
              });
            }
            if (!productItem) {
              productItem = await this.findProductItem(
                tx,
                item.productId,
                null,
                item.variation,
                item.quantity,
              );
            }
            if (!productItem) {
              productItem = await tx.productItem.findFirst({
                where: { productId: item.productId },
              });
            }

            if (productItem) {
              if (productItem.stock < item.quantity) {
                throw new Error(
                  `Estoque insuficiente para recuperação do produto ID ${item.productId}. Disponível: ${productItem.stock}, Solicitado: ${item.quantity}`,
                );
              }

              await tx.productItem.update({
                where: { id: productItem.id },
                data: {
                  stock: {
                    decrement: item.quantity,
                  },
                },
              });

              await tx.stockMovement.create({
                data: {
                  type: 'SUBTRACT',
                  quantity: item.quantity,
                  previousStock: productItem.stock,
                  newStock: productItem.stock - item.quantity,
                  observation: `Recuperação do pedido #${orderRecord.orderNumber}`,
                  productId: item.productId,
                  productItemId: productItem.id,
                },
              });

              const updatedAllItems = await tx.productItem.findMany({
                where: { productId: item.productId },
              });
              touchedProductIds.add(item.productId);
              const currentTotalStock = updatedAllItems.reduce(
                (acc, curr) => acc + curr.stock,
                0,
              );
              if (currentTotalStock <= 0) {
                let autoHide = true;
                if (orderRecord.storeId) {
                  const settings = await tx.storeSettings.findFirst({
                    where: { storeId: orderRecord.storeId },
                    select: { autoHideOutOfStock: true },
                  });
                  if (settings && settings.autoHideOutOfStock === false) {
                    autoHide = false;
                  }
                }
                if (autoHide) {
                  await tx.product.update({
                    where: { id: item.productId },
                    data: { isVisible: false },
                  });
                }
              } else {
                // Optionally set visible to true if we just recovered it and it had stock
                await tx.product.update({
                  where: { id: item.productId },
                  data: { isVisible: true },
                });
              }
            }
          }
        }

        await syncAffectedCombosAfterSale(
          tx,
          orderRecord.storeId,
          touchedProductIds,
          soldComboIds,
        );

        const updatedOrder = await tx.order.update({
          where: { id },
          data: {
            status: newStatus,
          },
          include: {
            items: true,
          },
        });

        return updatedOrder;
      },
      {
        maxWait: 15000,
        timeout: 30000,
      },
    );

    return this.mapToDomain(record);
  }
}

/** Colunas de peso do item (null quando o item não é vendido por peso). */
function weightColumns(item: {
  weightKg?: number | null;
  unitPricePerKg?: number | null;
  weightSource?: 'SCALE' | 'MANUAL' | null;
}) {
  if (!isWeighedItem(item)) return { weightKg: null, unitPricePerKg: null, weightSource: null };
  return {
    weightKg: item.weightKg,
    unitPricePerKg: item.unitPricePerKg ?? null,
    weightSource: item.weightSource ?? 'MANUAL',
  };
}
