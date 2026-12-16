import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../../../prisma/prisma.service';
import {
  IProductsRepository,
  ProductWithDetails,
} from '../../domain/repositories/iproducts.repository';
import { Prisma, Product, ProductImage } from '@prisma/client';
import { shouldTrackStock } from '../../domain/utils/stock-tracking';

@Injectable()
export class PrismaProductsRepository implements IProductsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: {
    title: string;
    description?: string | null;
    descriptionFormated?: string | null;
    categoryId: string;
    price?: any;
    promotionalPrice?: any;
    costPrice?: any;
    createdAt?: Date | string;
    isVisible?: boolean;
    isFeatured?: boolean;
    isCustomizable?: boolean;
    servesCount?: number | null;
    servesLabel?: string | null;
    isSoldByWeight?: boolean;
    tareWeightGrams?: number | null;
    trackStock?: boolean | null;
  }): Promise<Product> {
    return this.prisma.product.create({
      data: {
        title: data.title,
        description: data.description,
        descriptionFormated: data.descriptionFormated,
        categoryId: data.categoryId,
        price: data.price,
        promotionalPrice: data.promotionalPrice,
        costPrice: data.costPrice,
        isVisible: data.isVisible,
        isFeatured: data.isFeatured,
        isCustomizable: data.isCustomizable !== undefined ? data.isCustomizable : false,
        servesCount: data.servesCount !== undefined ? data.servesCount : null,
        servesLabel: data.servesLabel !== undefined ? data.servesLabel : null,
        isSoldByWeight: data.isSoldByWeight ?? false,
        tareWeightGrams: data.tareWeightGrams ?? null,
        trackStock: data.trackStock ?? null,
        ...(data.createdAt ? { createdAt: new Date(data.createdAt) } : {}),
      },
    });
  }

  async update(
    id: string,
    data: {
      title?: string;
      description?: string | null;
      descriptionFormated?: string | null;
      categoryId?: string;
      price?: any;
      promotionalPrice?: any;
      costPrice?: any;
      isVisible?: boolean;
      isFeatured?: boolean;
      isCustomizable?: boolean;
    servesCount?: number | null;
      servesLabel?: string | null;
    isSoldByWeight?: boolean;
    tareWeightGrams?: number | null;
      trackStock?: boolean | null;
    },
  ): Promise<Product> {
    return this.prisma.product.update({
      where: { id },
      data: {
        title: data.title,
        description: data.description,
        descriptionFormated: data.descriptionFormated,
        categoryId: data.categoryId,
        price: data.price,
        promotionalPrice: data.promotionalPrice,
        costPrice: data.costPrice,
        isVisible: data.isVisible !== undefined ? data.isVisible : undefined,
        isFeatured: data.isFeatured !== undefined ? data.isFeatured : undefined,
        isCustomizable: data.isCustomizable !== undefined ? data.isCustomizable : undefined,
        servesCount: data.servesCount !== undefined ? data.servesCount : undefined,
        servesLabel:
          data.servesLabel !== undefined ? data.servesLabel : undefined,
        isSoldByWeight: data.isSoldByWeight,
        tareWeightGrams: data.tareWeightGrams,
        // undefined = não mexe; null = volta a seguir a loja
        trackStock: data.trackStock,
      },
    });
  }

  /**
   * Preenche stockTracked (controle efetivo) a partir do padrão da loja de cada produto.
   * Uma consulta por loja; o catálogo costuma ter uma só.
   */
  private async withStockTracked<
    T extends Pick<Product, 'storeId' | 'trackStock' | 'isSoldByWeight'>,
  >(products: T[]): Promise<Array<T & { stockTracked: boolean }>> {
    const storeIds = Array.from(
      new Set(
        products.map((p) => p.storeId).filter((id): id is string => !!id),
      ),
    );
    const defaults = new Map<string, boolean>();
    if (storeIds.length > 0) {
      const settings = await this.prisma.storeSettings.findMany({
        where: { storeId: { in: storeIds } },
        select: { storeId: true, trackStockDefault: true },
      });
      for (const s of settings) {
        if (s.storeId) defaults.set(s.storeId, s.trackStockDefault !== false);
      }
    }
    return products.map((p) => ({
      ...p,
      stockTracked: shouldTrackStock(
        p,
        p.storeId ? (defaults.get(p.storeId) ?? true) : true,
      ),
    }));
  }

  /** Produto sem controle de estoque não é escondido automaticamente ao zerar. */
  private async shouldAutoHideOnZero(
    tx: Prisma.TransactionClient,
    productId: string,
  ): Promise<boolean> {
    const product = await tx.product.findUnique({
      where: { id: productId },
      select: { storeId: true, trackStock: true, isSoldByWeight: true },
    });
    if (!product?.storeId) return shouldTrackStock(product, true);
    const settings = await tx.storeSettings.findFirst({
      where: { storeId: product.storeId },
      select: { autoHideOutOfStock: true, trackStockDefault: true },
    });
    if (settings && settings.autoHideOutOfStock === false) return false;
    return shouldTrackStock(product, settings?.trackStockDefault ?? true);
  }

  async findStoreBusinessType(storeId: string): Promise<string | null> {
    const store = await this.prisma.store.findUnique({
      where: { id: storeId },
      select: { businessType: true },
    });
    return store?.businessType ?? null;
  }

  async findAll(params: {
    skip: number;
    take: number;
    search?: string;
    categoryId?: string;
    isVisible?: boolean;
    isFeatured?: boolean;
    excludeSoldByWeight?: boolean;
  }): Promise<ProductWithDetails[]> {
    const searchWords = params.search?.trim().split(/\s+/).filter(Boolean);
    const matchingIds = searchWords?.length
      ? await this.findAccentInsensitiveProductIds(searchWords)
      : undefined;

    const products = await this.prisma.product.findMany({
      skip: params.skip,
      take: params.take,
      where: {
        deletedAt: null,
        ...(params.isVisible !== undefined ? { isVisible: params.isVisible } : {}),
        ...(params.isFeatured !== undefined ? { isFeatured: params.isFeatured } : {}),
        ...(params.excludeSoldByWeight ? { isSoldByWeight: false } : {}),
        ...(searchWords && searchWords.length > 0
          ? {
              id: { in: matchingIds?.map(({ id }) => id) ?? [] },
            }
          : {}),
        ...(params.categoryId ? { categoryId: params.categoryId } : {}),
      },
      orderBy: { createdAt: 'desc' },
      include: {
        category: true,
        images: { orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] },
        variations: {
          include: {
            variation: {
              include: {
                options: {
                  orderBy: { value: 'asc' },
                },
              },
            },
          },
        },
        items: {
          include: {
            options: {
              include: {
                option: {
                  include: {
                    variation: true,
                  },
                },
              },
            },
          },
        },
      },
    });

    return this.withStockTracked(products);
  }

  async count(params: {
    search?: string;
    categoryId?: string;
    isVisible?: boolean;
    isFeatured?: boolean;
    excludeSoldByWeight?: boolean;
  }): Promise<number> {
    const searchWords = params.search?.trim().split(/\s+/).filter(Boolean);
    const matchingIds = searchWords?.length
      ? await this.findAccentInsensitiveProductIds(searchWords)
      : undefined;

    return this.prisma.product.count({
      where: {
        deletedAt: null,
        ...(params.isVisible !== undefined ? { isVisible: params.isVisible } : {}),
        ...(params.isFeatured !== undefined ? { isFeatured: params.isFeatured } : {}),
        ...(params.excludeSoldByWeight ? { isSoldByWeight: false } : {}),
        ...(searchWords && searchWords.length > 0
          ? {
              id: { in: matchingIds?.map(({ id }) => id) ?? [] },
            }
          : {}),
        ...(params.categoryId ? { categoryId: params.categoryId } : {}),
      },
    });
  }

  private findAccentInsensitiveProductIds(words: string[]) {
    const accentMapFrom = 'áàâãäåçéèêëíìîïñóòôõöúùûüýÿ';
    const accentMapTo = 'aaaaaaceeeeiiiinooooouuuuyy';
    const wordConditions = words.map((word) => {
      const pattern = `%${word}%`;
      return Prisma.sql`(
        translate(lower(p.title), ${accentMapFrom}, ${accentMapTo}) LIKE translate(lower(${pattern}), ${accentMapFrom}, ${accentMapTo})
        OR translate(lower(coalesce(p.description, '')), ${accentMapFrom}, ${accentMapTo}) LIKE translate(lower(${pattern}), ${accentMapFrom}, ${accentMapTo})
        OR translate(lower(c.title), ${accentMapFrom}, ${accentMapTo}) LIKE translate(lower(${pattern}), ${accentMapFrom}, ${accentMapTo})
      )`;
    });

    return this.prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      SELECT p.id
      FROM products p
      LEFT JOIN categories c ON c.id = p."categoryId"
      WHERE p."deletedAt" IS NULL
        AND ${Prisma.join(wordConditions, ' AND ')}
    `);
  }

  async checkCategoryExists(categoryId: string): Promise<boolean> {
    const cat = await this.prisma.category.findFirst({
      where: { id: categoryId, deletedAt: null },
      select: { id: true },
    });
    return !!cat;
  }

  async findById(id: string): Promise<ProductWithDetails | null> {
    const product = await this.prisma.product.findFirst({
      where: { id, deletedAt: null },
      include: {
        category: true,
        images: { orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] },
        variations: {
          include: {
            variation: {
              include: {
                options: {
                  orderBy: { value: 'asc' },
                },
              },
            },
          },
        },
        items: {
          include: {
            options: {
              include: {
                option: {
                  include: {
                    variation: true,
                  },
                },
              },
            },
          },
        },
      },
    });
    if (!product) return null;
    const [withTracking] = await this.withStockTracked([product]);
    return withTracking;
  }

  async addImages(productId: string, urls: string[]): Promise<void> {
    const last = await this.prisma.productImage.aggregate({
      where: { productId },
      _max: { position: true },
    });
    const start = (last._max.position ?? -1) + 1;
    await this.prisma.productImage.createMany({
      data: urls.map((url, index) => ({
        url,
        productId,
        position: start + index,
      })),
    });
  }

  async reorderImages(productId: string, imageIds: string[]): Promise<void> {
    await this.prisma.$transaction(
      imageIds.map((id, index) =>
        this.prisma.productImage.updateMany({
          where: { id, productId },
          data: { position: index },
        }),
      ),
    );
  }

  async findImageById(imageId: string): Promise<ProductImage | null> {
    return this.prisma.productImage.findUnique({
      where: { id: imageId },
    });
  }

  async removeImage(imageId: string): Promise<void> {
    await this.prisma.productImage.delete({
      where: { id: imageId },
    });
  }

  async replaceImage(imageId: string, newUrl: string): Promise<void> {
    await this.prisma.productImage.update({
      where: { id: imageId },
      data: { url: newUrl },
    });
  }

  async countImagesByUrl(url: string): Promise<number> {
    return this.prisma.productImage.count({
      where: { url },
    });
  }

  async findVariationsByIds(variationIds: string[]): Promise<{ id: string }[]> {
    return this.prisma.variation.findMany({
      where: {
        id: { in: variationIds },
        deletedAt: null,
      },
      select: { id: true },
    });
  }

  async findProductVariations(
    productId: string,
    variationIds: string[],
  ): Promise<{ variationId: string }[]> {
    return this.prisma.productVariation.findMany({
      where: {
        productId,
        variationId: { in: variationIds },
      },
      select: { variationId: true },
    });
  }

  async attachVariations(
    productId: string,
    variationIds: string[],
  ): Promise<void> {
    await this.prisma.productVariation.createMany({
      data: variationIds.map((variationId) => ({
        productId,
        variationId,
      })),
    });
  }

  async findItemsByProductId(productId: string): Promise<any[]> {
    return this.prisma.productItem.findMany({
      where: { productId },
      include: {
        options: {
          include: {
            option: true,
          },
        },
      },
    });
  }

  async replaceProductItemsTransaction(
    productId: string,
    variationStructureChanged: boolean,
    itemsToCreate: {
      stock: number;

      hash: string;
      optionIds: string[];
    }[],
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      // Remove item simples antigo, se existir
      await tx.productItem.deleteMany({
        where: {
          productId,
          hash: `simple_${productId}`,
        },
      });

      if (variationStructureChanged) {
        await tx.productItem.deleteMany({
          where: { productId },
        });
      }

      for (const item of itemsToCreate) {
        const createdItem = await tx.productItem.create({
          data: {
            productId,
            stock: item.stock,

            hash: item.hash,
          },
        });

        await tx.productItemOption.createMany({
          data: item.optionIds.map((optionId) => ({
            itemId: createdItem.id,
            optionId,
          })),
        });
      }

      // Verifica totalStock e aplica autoHideOutOfStock se zerado
      const allItems = await tx.productItem.findMany({
        where: { productId },
      });
      const totalStock = allItems.reduce((acc, curr) => acc + curr.stock, 0);

      if (totalStock <= 0) {
        if (await this.shouldAutoHideOnZero(tx, productId)) {
          await tx.product.update({
            where: { id: productId },
            data: { isVisible: false },
          });
        }
      }
    });
  }

  async updateSimpleItemTransaction(
    productId: string,
    stock: number,

    hash?: string,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.productItem.findFirst({
        where: { productId },
      });

      if (existing) {
        await tx.productItem.update({
          where: { id: existing.id },
          data: {
            stock,
            hash: hash || existing.hash || `simple_${productId}`,
          },
        });
      } else {
        await tx.productItem.create({
          data: {
            productId,
            stock: stock,
            hash: hash || `simple_${productId}`,
          },
        });
      }

      if (stock <= 0) {
        if (await this.shouldAutoHideOnZero(tx, productId)) {
          await tx.product.update({
            where: { id: productId },
            data: { isVisible: false },
          });
        }
      }
    });
  }

  async listItems(productId: string): Promise<any[]> {
    return this.prisma.productItem.findMany({
      where: { productId },
      include: {
        options: {
          include: {
            option: {
              include: {
                variation: true,
              },
            },
          },
        },
      },
    });
  }

  async findItemById(itemId: string): Promise<{ id: string } | null> {
    return this.prisma.productItem.findUnique({
      where: { id: itemId },
      select: { id: true },
    });
  }

  async updateItemStock(
    itemId: string,
    type: 'ADD' | 'SUBTRACT' | 'SET',
    quantity: number,
    observation?: string,
  ): Promise<any> {
    return this.prisma.$transaction(async (tx) => {
      // Trava a linha do item até o fim da transação: requisições simultâneas
      // (ex.: cliques rápidos em +/-) passam a ser aplicadas em fila, sem uma
      // sobrescrever a outra com um estoque lido desatualizado
      await tx.$queryRaw`SELECT id FROM product_items WHERE id = ${itemId} FOR UPDATE`;

      const item = await tx.productItem.findUnique({ where: { id: itemId } });
      if (!item) throw new NotFoundException('Item não encontrado');

      let newStock = item.stock;
      if (type === 'ADD') newStock += quantity;
      else if (type === 'SUBTRACT') newStock = Math.max(0, newStock - quantity);
      else if (type === 'SET') newStock = quantity;

      const updatedItem = await tx.productItem.update({
        where: { id: itemId },
        data: { stock: newStock },
        include: {
          options: {
            include: {
              option: {
                include: {
                  variation: true,
                },
              },
            },
          },
        },
      });

      await tx.stockMovement.create({
        data: {
          type,
          quantity,
          previousStock: item.stock,
          newStock,
          observation,
          productId: item.productId,
          productItemId: item.id,
        },
      });

      // Verifica totalStock e aplica autoHideOutOfStock se zerado
      const allItems = await tx.productItem.findMany({
        where: { productId: item.productId },
      });
      const totalStock = allItems.reduce((acc, curr) => acc + curr.stock, 0);

      if (totalStock <= 0) {
        if (await this.shouldAutoHideOnZero(tx, item.productId)) {
          await tx.product.update({
            where: { id: item.productId },
            data: { isVisible: false },
          });
        }
      }

      return updatedItem;
    });
  }

  async getStockHistory(productId: string): Promise<any[]> {
    return this.prisma.stockMovement.findMany({
      where: { productId },
      orderBy: { createdAt: 'desc' },
      include: {
        productItem: {
          include: {
            options: {
              include: {
                option: {
                  include: {
                    variation: true,
                  },
                },
              },
            },
          },
        },
      },
    });
  }

  async softDelete(id: string): Promise<string[]> {
    const product = await this.prisma.product.findUnique({
      where: { id },
      include: { images: { orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] } },
    });

    if (!product) return [];

    const imageUrls = product.images.map((img) => img.url);

    await this.prisma.product.delete({
      where: { id },
    });

    return imageUrls;
  }

  async deleteVariationTransaction(productId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      // Remove vínculos entre produto e variações
      await tx.productVariation.deleteMany({
        where: { productId },
      });

      // Remove vínculos das opções dos itens
      await tx.productItemOption.deleteMany({
        where: {
          item: { productId },
        },
      });

      // Remove todos os itens do produto
      await tx.productItem.deleteMany({
        where: { productId },
      });

      // Cria novamente um item simples vazio
      await tx.productItem.create({
        data: {
          productId,
          stock: 0,
          hash: `simple_${productId}`,

        },
      });
    });
  }

  async deleteVariationOptionTransaction(
    productId: string,
    optionId: string,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      // 1. Remove a opção dos itens do produto
      await tx.productItemOption.deleteMany({
        where: {
          optionId: optionId,
          item: { productId },
        },
      });

      // 2. Busca itens atualizados
      const items = await tx.productItem.findMany({
        where: { productId },
        include: { options: true },
      });

      // 3. Remove itens sem opções
      const itemsToDelete = items.filter((item) => item.options.length === 0);

      if (itemsToDelete.length > 0) {
        await tx.productItem.deleteMany({
          where: {
            id: { in: itemsToDelete.map((i) => i.id) },
          },
        });
      }
    });
  }

  async duplicate(id: string): Promise<ProductWithDetails> {
    const original = await this.prisma.product.findFirst({
      where: { id, deletedAt: null },
      include: {
        images: { orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] },
        variations: true,
        items: {
          include: {
            options: true,
          },
        },
      },
    });

    if (!original) {
      throw new NotFoundException('Produto original não encontrado');
    }

    const duplicated = await this.prisma.$transaction(async (tx) => {
      const clone = await tx.product.create({
        data: {
          title: `${original.title} (Cópia)`,
          description: original.description,
          descriptionFormated: original.descriptionFormated,
          categoryId: original.categoryId,
          price: original.price,
          promotionalPrice: original.promotionalPrice,
          costPrice: original.costPrice,
          trackStock: original.trackStock,
        },
      });

      if (original.images.length > 0) {
        await tx.productImage.createMany({
          data: original.images.map((img, index) => ({
            url: img.url,
            productId: clone.id,
            position: index,
          })),
        });
      }

      if (original.variations.length > 0) {
        await tx.productVariation.createMany({
          data: original.variations.map((v) => ({
            productId: clone.id,
            variationId: v.variationId,
          })),
        });
      }

      const isSimple = original.variations.length === 0;

      if (isSimple) {
        await tx.productItem.create({
          data: {
            productId: clone.id,
            stock: 0,

            hash: `simple_${clone.id}`,
          },
        });
      } else {
        for (const item of original.items) {
          const duplicatedItem = await tx.productItem.create({
            data: {
              productId: clone.id,
              stock: 0,

              hash: item.hash,
            },
          });

          if (item.options.length > 0) {
            await tx.productItemOption.createMany({
              data: item.options.map((opt) => ({
                itemId: duplicatedItem.id,
                optionId: opt.optionId,
              })),
            });
          }
        }
      }

      return clone;
    });

    return this.findById(duplicated.id) as Promise<ProductWithDetails>;
  }
}
