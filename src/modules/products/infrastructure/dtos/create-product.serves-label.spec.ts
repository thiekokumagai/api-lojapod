import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { CreateProductDto } from './create-product.dto';
import { UpdateProductDto } from './update-product.dto';
import { PrismaProductsRepository } from '../database/prisma-products.repository';

const pipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});

const baseProduct = {
  title: 'Panetone',
  categoryId: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
  price: 89.9,
};

const create = (servesLabel: unknown) =>
  pipe.transform(
    { ...baseProduct, servesLabel },
    { type: 'body', metatype: CreateProductDto },
  ) as Promise<CreateProductDto>;

describe('CreateProductDto / UpdateProductDto — servesLabel (texto livre)', () => {
  it.each([
    ['6 a 8', '6 a 8'],
    ['  até   12 ', 'até 12'],
    ['10', '10'],
  ])('aceita "%s" e grava "%s"', async (input, expected) => {
    expect((await create(input)).servesLabel).toBe(expected);
  });

  it('vazio ou só espaços vira null', async () => {
    expect((await create('')).servesLabel).toBeNull();
    expect((await create('   ')).servesLabel).toBeNull();
  });

  it('null limpa o valor na atualização', async () => {
    const dto = (await pipe.transform(
      { servesLabel: null },
      { type: 'body', metatype: UpdateProductDto },
    )) as UpdateProductDto;
    expect(dto.servesLabel).toBeNull();
  });

  it('recusa texto com mais de 40 caracteres e valor que não é texto', async () => {
    await expect(create('x'.repeat(41))).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(create(8)).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('PrismaProductsRepository — servesLabel', () => {
  const build = () => {
    const prisma = {
      product: {
        create: jest.fn((args: unknown) => Promise.resolve(args)),
        update: jest.fn((args: unknown) => Promise.resolve(args)),
      },
    };
    return { prisma, repo: new PrismaProductsRepository(prisma as never) };
  };

  it('grava o texto na criação e null quando não vem', async () => {
    const { prisma, repo } = build();
    await repo.create({ ...baseProduct, servesLabel: '6 a 8' } as never);
    await repo.create({ ...baseProduct } as never);
    const calls = prisma.product.create.mock.calls as [
      { data: { servesLabel: unknown } },
    ][];
    expect(calls[0][0].data.servesLabel).toBe('6 a 8');
    expect(calls[1][0].data.servesLabel).toBeNull();
  });

  it('na atualização, só mexe no texto quando ele vem', async () => {
    const { prisma, repo } = build();
    await repo.update('p1', { servesLabel: 'até 12' } as never);
    await repo.update('p1', { title: 'Outro' } as never);
    const calls = prisma.product.update.mock.calls as [
      { data: { servesLabel: unknown } },
    ][];
    expect(calls[0][0].data.servesLabel).toBe('até 12');
    expect(calls[1][0].data.servesLabel).toBeUndefined();
  });
});
