import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  NotFoundException,
} from '@nestjs/common';
import { AcceptPublicCourierRouteUseCase } from './accept-public-courier-route.use-case';
import { DeliverPublicRouteOrderUseCase } from './deliver-public-route-order.use-case';

const recent = () => new Date();

describe('AcceptPublicCourierRouteUseCase (entrar na rota pelo link)', () => {
  let prisma: any;
  let events: any;
  let useCase: AcceptPublicCourierRouteUseCase;

  const openRoute = (over: any = {}) => ({
    id: 'tx-1',
    storeId: 'store-1',
    courierId: null,
    courier: null,
    createdAt: recent(),
    routeMetadata: { orderIds: ['o-1'], status: 'OPEN' },
    ...over,
  });

  beforeEach(() => {
    prisma = {
      courierTransaction: {
        findFirst: jest.fn(),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        update: jest.fn().mockResolvedValue({}),
      },
      courier: {
        findMany: jest.fn().mockResolvedValue([]),
        create: jest
          .fn()
          .mockImplementation(({ data }: any) =>
            Promise.resolve({ id: 'c-new', ...data }),
          ),
      },
    };
    events = { notifyOrderUpdated: jest.fn() };
    useCase = new AcceptPublicCourierRouteUseCase(prisma, events);
  });

  it('telefone já cadastrado com outro nome: atribui a esse cadastro e devolve nome e telefone dele', async () => {
    {
      prisma.courierTransaction.findFirst.mockResolvedValueOnce(openRoute());
      prisma.courier.findMany.mockResolvedValueOnce([
        {
          id: 'c-7',
          name: 'Vitinho',
          phone: '(67) 99112-2210',
          isActive: true,
        },
      ]);
      prisma.courierTransaction.findFirst.mockResolvedValueOnce(null);

      const res = await useCase.execute('tok', {
        name: 'Thieko kumagai',
        phone: '(67) 99112-2210',
      });

      expect(res.resumed).toBe(false);
      // O celular passa a guardar o cadastro (o nome digitado não abriria a rota)
      expect(res.courier).toEqual({
        id: 'c-7',
        name: 'Vitinho',
        phone: '(67) 99112-2210',
      });
      expect(res).not.toHaveProperty('courierKey');
      expect(prisma.courierTransaction.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ courierId: 'c-7' }),
        }),
      );
    }
  });

  it('telefone novo: cria o motoboy na loja da rota e atribui a rota', async () => {
    prisma.courierTransaction.findFirst.mockResolvedValueOnce(openRoute());

    const res = await useCase.execute('tok', {
      name: '  João  Silva ',
      phone: '+55 (66) 99999-0000',
    });

    expect(prisma.courier.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { storeId: 'store-1' } }),
    );
    expect(prisma.courier.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          name: 'João Silva',
          phone: '(66) 99999-0000',
          isActive: true,
          storeId: 'store-1',
        },
      }),
    );
    const update = prisma.courierTransaction.updateMany.mock.calls[0][0];
    expect(update.where).toEqual({ id: 'tx-1', courierId: null });
    expect(update.data.courierId).toBe('c-new');
    expect(update.data.routeMetadata.status).toBe('ASSIGNED');
    expect(update.data.routeMetadata.orderIds).toEqual(['o-1']);
    expect(res.resumed).toBe(false);
    expect(events.notifyOrderUpdated).toHaveBeenCalledWith({
      id: 'route_updated',
      storeId: 'store-1',
    });
  });

  it('telefone já cadastrado (em outro formato): reaproveita o cadastro', async () => {
    prisma.courierTransaction.findFirst
      .mockResolvedValueOnce(openRoute())
      .mockResolvedValue(null);
    prisma.courier.findMany.mockResolvedValue([
      { id: 'c-1', name: 'João', phone: '(66) 99999-0000', isActive: true },
    ]);

    const res = await useCase.execute('tok', {
      name: 'Joao',
      phone: '66999990000',
    });

    expect(prisma.courier.create).not.toHaveBeenCalled();
    expect(
      prisma.courierTransaction.updateMany.mock.calls[0][0].data.courierId,
    ).toBe('c-1');
    expect(res.courier.id).toBe('c-1');
  });

  it('motoboy inativo é bloqueado', async () => {
    prisma.courierTransaction.findFirst.mockResolvedValueOnce(openRoute());
    prisma.courier.findMany.mockResolvedValue([
      { id: 'c-1', name: 'João', phone: '66999990000', isActive: false },
    ]);

    await expect(
      useCase.execute('tok', { name: 'João', phone: '66999990000' }),
    ).rejects.toThrow(ForbiddenException);
    expect(prisma.courierTransaction.updateMany).not.toHaveBeenCalled();
  });

  it('motoboy com outra rota em andamento não pega esta', async () => {
    prisma.courierTransaction.findFirst
      .mockResolvedValueOnce(openRoute())
      .mockResolvedValueOnce({ id: 'tx-outra' });
    prisma.courier.findMany.mockResolvedValue([
      { id: 'c-1', name: 'João', phone: '66999990000', isActive: true },
    ]);

    await expect(
      useCase.execute('tok', { name: 'João', phone: '66999990000' }),
    ).rejects.toThrow('Você já tem uma rota em andamento');
    const activeQuery = prisma.courierTransaction.findFirst.mock.calls[1][0];
    expect(activeQuery.where).toEqual(
      expect.objectContaining({
        courierId: 'c-1',
        type: 'FEE',
        id: { not: 'tx-1' },
        orders: {
          some: { status: { in: ['PENDING', 'CONFIRMED', 'DISPATCHED'] } },
        },
      }),
    );
    expect(prisma.courierTransaction.updateMany).not.toHaveBeenCalled();
  });

  it('dois aceitando juntos: quem perde recebe "Rota já aceita por Fulano"', async () => {
    prisma.courierTransaction.findFirst
      .mockResolvedValueOnce(openRoute())
      .mockResolvedValueOnce({ courier: { name: 'Pedro Alves' } });
    prisma.courierTransaction.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      useCase.execute('tok', { name: 'João', phone: '66999990000' }),
    ).rejects.toThrow(new ConflictException('Rota já aceita por Pedro.'));
  });

  describe('rota já atribuída', () => {
    const assigned = () =>
      openRoute({
        courierId: 'c-1',
        courier: {
          id: 'c-1',
          name: 'João Silva',
          phone: '(66) 99999-0000',
          isActive: true,
        },
        routeMetadata: {
          orderIds: ['o-1'],
          status: 'ASSIGNED',
          acceptedAt: '2026-12-01T10:00:00.000Z',
        },
      });

    it('mesmo telefone e primeiro nome: retoma num celular novo sem precisar de chave', async () => {
      prisma.courierTransaction.findFirst.mockResolvedValueOnce(assigned());

      const res = await useCase.execute('tok', {
        name: 'joão',
        phone: '66999990000',
      });

      expect(res.resumed).toBe(true);
      expect(res.courier).toEqual({ id: 'c-1', name: 'João Silva', phone: '(66) 99999-0000' });
      expect(prisma.courierTransaction.update).not.toHaveBeenCalled();
      expect(prisma.courier.create).not.toHaveBeenCalled();
    });

    it('não cai na trava de rota ativa ao voltar para a própria rota', async () => {
      prisma.courierTransaction.findFirst.mockResolvedValueOnce(assigned());
      await useCase.execute('tok', { name: 'João', phone: '66999990000' });
      expect(prisma.courierTransaction.findFirst).toHaveBeenCalledTimes(1);
    });

    it('telefone certo com nome errado é recusado', async () => {
      prisma.courierTransaction.findFirst.mockResolvedValueOnce(assigned());
      await expect(
        useCase.execute('tok', { name: 'Carlos', phone: '66999990000' }),
      ).rejects.toThrow(
        new ForbiddenException('Dados não conferem, fale com a loja.'),
      );
      expect(prisma.courierTransaction.update).not.toHaveBeenCalled();
    });

    it('outro telefone é recusado', async () => {
      prisma.courierTransaction.findFirst.mockResolvedValueOnce(assigned());
      await expect(
        useCase.execute('tok', { name: 'João', phone: '66911112222' }),
      ).rejects.toThrow(new ConflictException('Rota já aceita por João.'));
    });
  });

  it('valida nome, telefone, rota inexistente e expirada', async () => {
    await expect(
      useCase.execute('tok', { name: 'J', phone: '66999990000' }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      useCase.execute('tok', { name: 'João', phone: '9999' }),
    ).rejects.toThrow(BadRequestException);

    prisma.courierTransaction.findFirst.mockResolvedValueOnce(null);
    await expect(
      useCase.execute('tok', { name: 'João', phone: '66999990000' }),
    ).rejects.toThrow(NotFoundException);

    const old = new Date(Date.now() - 49 * 60 * 60 * 1000);
    prisma.courierTransaction.findFirst.mockResolvedValueOnce(
      openRoute({ createdAt: old, routeMetadata: {} }),
    );
    await expect(
      useCase.execute('tok', { name: 'João', phone: '66999990000' }),
    ).rejects.toThrow(GoneException);
  });
});

describe('DeliverPublicRouteOrderUseCase (botão "Entregue")', () => {
  let prisma: any;
  let updateStatus: any;
  let useCase: DeliverPublicRouteOrderUseCase;

  const route = (over: any = {}) => ({
    id: 'tx-1',
    storeId: 'store-1',
    courierId: 'c-1',
    courier: { id: 'c-1', name: 'João Silva', phone: '(66) 99999-0000', isActive: true },
    createdAt: recent(),
    routeMetadata: { deliveries: {} },
    orders: [
      { id: 'o-1', orderNumber: 10, status: 'DISPATCHED', storeId: 'store-1' },
      { id: 'o-2', orderNumber: 11, status: 'CANCELLED', storeId: 'store-1' },
      {
        id: 'o-x',
        orderNumber: 12,
        status: 'DISPATCHED',
        storeId: 'outra-loja',
      },
    ],
    ...over,
  });

  beforeEach(() => {
    prisma = {
      courierTransaction: { findFirst: jest.fn() },
      $executeRaw: jest.fn().mockResolvedValue(1),
    };
    updateStatus = { execute: jest.fn().mockResolvedValue({}) };
    useCase = new DeliverPublicRouteOrderUseCase(prisma, updateStatus);
  });

  it('marca como entregue pelo fluxo do admin, na loja da rota, deixando o pagamento em aberto', async () => {
    prisma.courierTransaction.findFirst.mockResolvedValue(route());

    const res = await useCase.execute('tok', {
      orderId: 'o-1',
    });

    expect(updateStatus.execute).toHaveBeenCalledWith(
      'o-1',
      { status: 'COMPLETED' },
      { storeId: 'store-1', role: 'COURIER' },
    );
    expect(updateStatus.execute.mock.calls[0][1]).not.toHaveProperty(
      'paymentStatus',
    );
    expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
    const values = prisma.$executeRaw.mock.calls[0].slice(1);
    expect(values).toContain('o-1');
    expect(values).toContain('tx-1');
    const saved = JSON.parse(values.find((v: any) => typeof v === 'string' && v.startsWith('{')));
    expect(saved.deliveredAt).toBeDefined();
    expect(res.delivery.deliveredAt).toBeDefined();
  });

  it('entregar de novo não chama nada outra vez', async () => {
    prisma.courierTransaction.findFirst.mockResolvedValue(
      route({
        routeMetadata: {
          deliveries: { 'o-1': { deliveredAt: 'x' } },
        },
        orders: [
          {
            id: 'o-1',
            orderNumber: 10,
            status: 'COMPLETED',
            storeId: 'store-1',
          },
        ],
      }),
    );
    const res = await useCase.execute('tok', {
      orderId: 'o-1',
    });
    expect(res.alreadyDelivered).toBe(true);
    expect(res.delivery.deliveredAt).toBe('x');
    expect(updateStatus.execute).not.toHaveBeenCalled();
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
  });

  it('rota ainda sem motoboy ou com motoboy desativado não entrega', async () => {
    prisma.courierTransaction.findFirst.mockResolvedValue(
      route({ courierId: null, courier: null }),
    );
    await expect(useCase.execute('tok', { orderId: 'o-1' })).rejects.toThrow(
      ForbiddenException,
    );
    prisma.courierTransaction.findFirst.mockResolvedValue(
      route({ courier: { ...route().courier, isActive: false } }),
    );
    await expect(useCase.execute('tok', { orderId: 'o-1' })).rejects.toThrow(
      ForbiddenException,
    );
    expect(updateStatus.execute).not.toHaveBeenCalled();
  });

  it('recusa pedido cancelado, de fora da rota ou de outra loja', async () => {
    prisma.courierTransaction.findFirst.mockResolvedValue(route());
    await expect(useCase.execute('tok', { orderId: 'o-2' })).rejects.toThrow(
      ConflictException,
    );
    await expect(useCase.execute('tok', { orderId: 'nao-existe' })).rejects.toThrow(
      NotFoundException,
    );
    await expect(useCase.execute('tok', { orderId: 'o-x' })).rejects.toThrow(
      NotFoundException,
    );
    expect(updateStatus.execute).not.toHaveBeenCalled();
  });

  it('rota expirada não aceita entrega', async () => {
    const old = new Date(Date.now() - 49 * 60 * 60 * 1000);
    prisma.courierTransaction.findFirst.mockResolvedValue(
      route({ createdAt: old }),
    );
    await expect(useCase.execute('tok', { orderId: 'o-1' })).rejects.toThrow(
      GoneException,
    );
  });
});
