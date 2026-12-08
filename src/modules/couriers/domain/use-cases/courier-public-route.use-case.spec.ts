import { RegisterCourierFeeUseCase } from './register-courier-fee.use-case';
import { GetPublicCourierRouteUseCase } from './get-public-courier-route.use-case';
import { StartPublicCourierRouteUseCase } from './start-public-courier-route.use-case';
import { NotFoundException, GoneException, ForbiddenException } from '@nestjs/common';

describe('Courier Public Route UseCases', () => {
  let prisma: any;
  let eventsGateway: any;
  let registerUseCase: RegisterCourierFeeUseCase;
  let getPublicUseCase: GetPublicCourierRouteUseCase;
  let startPublicUseCase: StartPublicCourierRouteUseCase;

  beforeEach(() => {
    prisma = {
      courier: {
        findUnique: jest.fn(),
      },
      courierTransaction: {
        create: jest.fn(),
        findFirst: jest.fn(),
        update: jest.fn(),
      },
      order: {
        updateMany: jest.fn(),
      },
    };
    eventsGateway = {
      notifyOrderUpdated: jest.fn(),
    };

    registerUseCase = new RegisterCourierFeeUseCase(prisma, eventsGateway);
    getPublicUseCase = new GetPublicCourierRouteUseCase(prisma);
    startPublicUseCase = new StartPublicCourierRouteUseCase(prisma, eventsGateway);
  });

  describe('RegisterCourierFeeUseCase', () => {
    it('deve gerar publicToken, salvar routeMetadata e storeId na transação', async () => {
      prisma.courier.findUnique.mockResolvedValue({ storeId: 'store-1' });
      prisma.courierTransaction.create.mockImplementation((args: any) => Promise.resolve({
        id: 'tx-1',
        ...args.data,
      }));
      prisma.order.updateMany.mockResolvedValue({ count: 2 });

      const result = await registerUseCase.execute({
        courierId: 'c-1',
        amount: 25,
        description: 'Rota teste',
        orderIds: ['o-1', 'o-2'],
        returnToStore: true,
      });

      expect(result.publicToken).toHaveLength(32); // 16 bytes hex
      expect(result.storeId).toBe('store-1');
      expect((result.routeMetadata as any).orderIds).toEqual(['o-1', 'o-2']);
      expect((result.routeMetadata as any).returnToStore).toBe(true);
      expect((result.routeMetadata as any).expiresAt).toBeDefined();
      expect(prisma.order.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['o-1', 'o-2'] }, storeId: 'store-1' },
        data: { courierTransactionId: 'tx-1' },
      });
      expect(eventsGateway.notifyOrderUpdated).toHaveBeenCalledWith({
        id: 'route_updated',
        storeId: 'store-1',
      });
    });
  });

  describe('GetPublicCourierRouteUseCase', () => {
    it('deve retornar 404 se token não existir', async () => {
      prisma.courierTransaction.findFirst.mockResolvedValue(null);
      await expect(getPublicUseCase.execute('token-inexistente')).rejects.toThrow(NotFoundException);
    });

    it('deve retornar 410 se a rota tiver expirado (>48h)', async () => {
      const expiredDate = new Date(Date.now() - 49 * 60 * 60 * 1000);
      prisma.courierTransaction.findFirst.mockResolvedValue({
        id: 'tx-1',
        createdAt: expiredDate,
        routeMetadata: { expiresAt: expiredDate.toISOString() },
      });

      await expect(getPublicUseCase.execute('token-expirado')).rejects.toThrow(GoneException);
    });

    it('deve ordenar as paradas na ordem salva em routeMetadata.orderIds', async () => {
      const now = new Date();
      prisma.courierTransaction.findFirst.mockResolvedValue({
        id: 'tx-1',
        publicToken: 'valid-token',
        amount: 30,
        description: 'Rota 2 paradas',
        createdAt: now,
        storeId: 'store-1',
        courierId: 'c-1',
        courier: { id: 'c-1', name: 'João', phone: '11999999999', isActive: true },
        store: { id: 'store-1', name: 'Loja Teste' },
        routeMetadata: {
          orderIds: ['order-b', 'order-a'],
          returnToStore: false,
        },
        orders: [
          { id: 'order-a', orderNumber: 101, status: 'PENDING', totalOrder: 50, storeId: 'store-1' },
          { id: 'order-b', orderNumber: 102, status: 'CONFIRMED', totalOrder: 80, storeId: 'store-1' },
        ],
      });

      const res: any = await getPublicUseCase.execute('valid-token');
      expect(res.access).toBe('FULL');
      expect(res.orders).toHaveLength(2);
      expect(res.orders[0].id).toBe('order-b');
      expect(res.orders[1].id).toBe('order-a');
      expect(res.courier.name).toBe('João');
    });

    it('deve selecionar e retornar installments nos pedidos da rota (com padrão 1)', async () => {
      const now = new Date();
      prisma.courierTransaction.findFirst.mockResolvedValue({
        id: 'tx-1',
        publicToken: 'valid-token',
        amount: 15,
        description: 'Rota parcelada',
        createdAt: now,
        storeId: 'store-1',
        courierId: 'c-1',
        courier: { id: 'c-1', name: 'Thieko', phone: '11999999999', isActive: true },
        store: { id: 'store-1', title: 'Demo' },
        routeMetadata: {
          orderIds: ['order-1', 'order-2'],
          returnToStore: false,
        },
        orders: [
          {
            id: 'order-1',
            orderNumber: 7609,
            status: 'PENDING',
            totalOrder: 117.16,
            paymentMethod: 'credit',
            paymentStatus: 'PENDING',
            installments: 2,
            storeId: 'store-1',
          },
          {
            id: 'order-2',
            orderNumber: 7610,
            status: 'PENDING',
            totalOrder: 50,
            paymentMethod: 'cash',
            paymentStatus: 'PENDING',
            installments: null,
            storeId: 'store-1',
          },
        ],
      });

      const res: any = await getPublicUseCase.execute('valid-token');
      expect(prisma.courierTransaction.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          include: expect.objectContaining({
            orders: expect.objectContaining({
              select: expect.objectContaining({
                installments: true,
              }),
            }),
          }),
        }),
      );
      expect(res.orders[0].installments).toBe(2);
      expect(res.orders[1].installments).toBe(1);
    });

    it('devolve o endereço da loja sem CEP (com cidade, UF e Brasil) para a origem do Google Maps', async () => {
      const typedPrisma = prisma as {
        courierTransaction: { findFirst: jest.Mock };
      };
      typedPrisma.courierTransaction.findFirst.mockResolvedValue({
        id: 'tx-1',
        publicToken: 'valid-token',
        amount: 10,
        createdAt: new Date(),
        storeId: 'store-1',
        courierId: 'c-1',
        courier: {
          id: 'c-1',
          name: 'João',
          phone: '11999999999',
          isActive: true,
        },
        store: {
          id: 'store-1',
          title: 'Demo',
          storeSettings: {
            storeName: 'Demo',
            street: 'Av Loja',
            number: '10',
            neighborhood: 'Centro',
            city: 'Cidade Exemplo',
            state: 'mt',
            cep: '78000001',
          },
        },
        routeMetadata: { orderIds: [] },
        orders: [],
      });

      const res = await getPublicUseCase.execute('valid-token');
      expect(res.store.address).toBe(
        'Av Loja, 10 - Centro, Cidade Exemplo - MT, Brasil',
      );
    });
  });

  describe('StartPublicCourierRouteUseCase', () => {
    it('deve marcar pedidos PENDING/CONFIRMED como DISPATCHED e gravar startedAt', async () => {
      const now = new Date();
      prisma.courierTransaction.findFirst.mockResolvedValue({
        id: 'tx-1',
        publicToken: 'valid-token',
        createdAt: now,
        storeId: 'store-1',
        courierId: 'c-1',
        courier: { id: 'c-1', name: 'João', phone: '11999999999', isActive: true },
        routeMetadata: { orderIds: ['o-1', 'o-2'] },
        orders: [
          { id: 'o-1', status: 'PENDING', storeId: 'store-1' },
          { id: 'o-2', status: 'CONFIRMED', storeId: 'store-1' },
          { id: 'o-3', status: 'CANCELLED', storeId: 'store-1' },
        ],
      });
      prisma.order.updateMany.mockResolvedValue({ count: 2 });
      prisma.courierTransaction.update.mockResolvedValue({});

      const result = await startPublicUseCase.execute('valid-token');
      expect(result.success).toBe(true);
      expect(result.dispatchedOrdersCount).toBe(2);
      expect(prisma.order.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['o-1', 'o-2'] } },
        data: { status: 'DISPATCHED' },
      });
      expect(prisma.courierTransaction.update).toHaveBeenCalled();
      expect(eventsGateway.notifyOrderUpdated).toHaveBeenCalledWith({
        id: 'route_started',
        storeId: 'store-1',
      });
    });

    it('deve ser idempotente se já tiver sido iniciada', async () => {
      const now = new Date();
      const existingStartedAt = new Date(Date.now() - 10 * 60 * 1000).toISOString();
      prisma.courierTransaction.findFirst.mockResolvedValue({
        id: 'tx-1',
        publicToken: 'valid-token',
        createdAt: now,
        storeId: 'store-1',
        courierId: 'c-1',
        courier: { id: 'c-1', name: 'João', phone: '11999999999', isActive: true },
        routeMetadata: { orderIds: ['o-1'], startedAt: existingStartedAt },
        orders: [
          { id: 'o-1', status: 'DISPATCHED', storeId: 'store-1' },
        ],
      });

      const result = await startPublicUseCase.execute('valid-token');
      expect(result.success).toBe(true);
      expect(result.alreadyStarted).toBe(true);
      expect(result.startedAt).toBe(existingStartedAt);
      expect(prisma.courierTransaction.update).not.toHaveBeenCalled();
    });
  });

  describe('Rota compartilhada no grupo', () => {
    it('cria a rota sem motoboy como OPEN, com a loja de quem criou', async () => {
      prisma.courierTransaction.create.mockImplementation((args: any) => Promise.resolve({ id: 'tx-9', ...args.data }));
      prisma.order.updateMany.mockResolvedValue({ count: 1 });

      const result = await registerUseCase.execute({
        amount: 20,
        description: 'Rota do grupo',
        orderIds: ['o-1'],
        storeId: 'store-1',
      });

      expect(prisma.courier.findUnique).not.toHaveBeenCalled();
      expect(result.courierId).toBeNull();
      expect(result.storeId).toBe('store-1');
      expect((result.routeMetadata as any).status).toBe('OPEN');
      expect(prisma.order.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['o-1'] }, storeId: 'store-1' },
        data: { courierTransactionId: 'tx-9' },
      });
    });

    const openRoute = () => ({
      id: 'tx-1',
      publicToken: 'valid-token',
      amount: 20,
      description: 'Rota do grupo',
      createdAt: new Date(),
      storeId: 'store-1',
      courierId: null,
      courier: null,
      store: { id: 'store-1', title: 'Demo', storeSettings: { storeName: 'Demo', phone: '6633334444', street: 'Rua A' } },
      routeMetadata: { orderIds: ['o-1'], status: 'OPEN', stopsCoordinates: { 'o-1': { lat: 1, lng: 2 } } },
      orders: [
        {
          id: 'o-1',
          orderNumber: 10,
          status: 'CONFIRMED',
          customerName: 'Maria',
          customerPhone: '66999990000',
          street: 'Rua B',
          number: '12',
          neighborhood: 'Centro',
          city: 'Sinop',
          totalOrder: 50,
          storeId: 'store-1',
        },
      ],
    });

    it('rota aberta mostra só bairro, cidade e taxa: nada de nome, telefone, endereço ou coordenadas', async () => {
      prisma.courierTransaction.findFirst.mockResolvedValue(openRoute());
      const res: any = await getPublicUseCase.execute('valid-token');

      expect(res.status).toBe('OPEN');
      expect(res.access).toBe('PREVIEW');
      expect(res.amount).toBe(20);
      expect(res.courier).toBeNull();
      expect(res.orders).toEqual([{ id: 'o-1', orderNumber: 10, status: 'CONFIRMED', neighborhood: 'Centro', city: 'Sinop' }]);
      expect(res.store.stopsCoordinates).toEqual({});
      expect(res.store.phone).toBeNull();
      expect(JSON.stringify(res)).not.toMatch(/Maria|66999990000|Rua B/);
    });

    it('rota com motoboy abre completa só com o link (sem chave, decisão do usuário)', async () => {
      prisma.courierTransaction.findFirst.mockResolvedValue({
        ...openRoute(),
        courierId: 'c-1',
        courier: { id: 'c-1', name: 'João Silva', phone: '66988887777', isActive: true },
        routeMetadata: { orderIds: ['o-1'], status: 'ASSIGNED', },
      });
      const res: any = await getPublicUseCase.execute('valid-token');
      expect(res.access).toBe('FULL');
      expect(res.orders[0]).toMatchObject({ customerName: 'Maria', street: 'Rua B' });
    });

    it('motoboy da rota desativado: iniciar é recusado e não mexe nos pedidos', async () => {
      prisma.courierTransaction.findFirst.mockResolvedValue({
        id: 'tx-1',
        createdAt: new Date(),
        storeId: 'store-1',
        courierId: 'c-1',
        courier: { id: 'c-1', name: 'João', phone: '11999999999', isActive: false },
        routeMetadata: {},
        orders: [{ id: 'o-1', status: 'CONFIRMED', storeId: 'store-1' }],
      });
      await expect(startPublicUseCase.execute('valid-token')).rejects.toThrow(ForbiddenException);
      expect(prisma.order.updateMany).not.toHaveBeenCalled();
    });

    it('rota aberta não pode ser iniciada', async () => {
      prisma.courierTransaction.findFirst.mockResolvedValue({
        id: 'tx-1',
        createdAt: new Date(),
        storeId: 'store-1',
        courierId: null,
        routeMetadata: {},
        orders: [],
      });
      await expect(startPublicUseCase.execute('valid-token')).rejects.toThrow(ForbiddenException);
    });
  });
});
