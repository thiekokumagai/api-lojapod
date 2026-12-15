import { CreateOrderUseCase } from './create-order.use-case';

const UNIT = {
  id: 'p-un',
  title: 'Refrigerante',
  price: 6,
  promotionalPrice: null,
  isVisible: true,
  isSoldByWeight: false,
  items: [{ id: 'pi-un', stock: 10, options: [] }],
};

// Mesmo celular com dois apps instalados: app-A logado na loja A, app-B na loja B
const USERS = [
  {
    id: 'u-a',
    storeId: 'store-a',
    webPushSubscription: [{ endpoint: 'https://push/app-a' }],
  },
  {
    id: 'u-b',
    storeId: 'store-b',
    webPushSubscription: [{ endpoint: 'https://push/app-b' }],
  },
];

function build(storeId: string | undefined) {
  const sendNotifications = jest.fn().mockResolvedValue(undefined);
  const usersRepository = {
    findAll: jest.fn().mockResolvedValue(USERS),
    findAllByStore: jest.fn((id: string) =>
      Promise.resolve(USERS.filter((u) => u.storeId === id)),
    ),
  };
  const useCase = new CreateOrderUseCase(
    {
      saveWithStockDecrement: jest.fn((saved: Record<string, unknown>) =>
        Promise.resolve({ ...saved, id: 'o1', orderNumber: 8838 }),
      ),
    } as never,
    { execute: jest.fn() } as never,
    { findById: jest.fn(), update: jest.fn() } as never,
    { sendNotifications } as never,
    usersRepository as never,
    { emitNovoPedido: jest.fn() } as never,
    {
      notifyNewOrder: jest.fn(),
      notifyOrderUpdated: jest.fn(),
      emitToStore: jest.fn(),
      notifyCatalogRefresh: jest.fn(),
      server: { emit: jest.fn() },
    } as never,
    { getStoreId: jest.fn().mockReturnValue(storeId) } as never,
    {
      get: jest.fn().mockResolvedValue({
        promoPaymentMethods: ['pix'],
        paymentGateways: {},
        paymentRules: [],
      }),
    } as never,
    {
      product: { findUnique: jest.fn().mockResolvedValue(UNIT) },
      orderBump: { findUnique: jest.fn() },
      combo: { findUnique: jest.fn() },
    } as never,
    {} as never,
  );
  return { useCase, sendNotifications, usersRepository };
}

const order = {
  customerName: 'Cliente',
  customerPhone: '67999990000',
  paymentType: 'entrega',
  paymentMethod: 'Dinheiro',
  deliveryModality: 'STORE_PICKUP',
  itemsTotal: 6,
  freight: 0,
  totalOrder: 6,
  items: [
    { productId: UNIT.id, productName: 'Refrigerante', quantity: 1, price: 6 },
  ],
};

describe('CreateOrderUseCase — push de pedido novo por loja', () => {
  it('pedido da loja A notifica só o app da loja A, nunca o da loja B', async () => {
    const { useCase, sendNotifications, usersRepository } = build('store-a');
    await useCase.execute(order as never);

    expect(usersRepository.findAllByStore).toHaveBeenCalledWith('store-a');
    expect(usersRepository.findAll).not.toHaveBeenCalled();
    expect(sendNotifications).toHaveBeenCalledTimes(1);
    const calls = sendNotifications.mock.calls as unknown[][];
    const webSubs = calls[0][4] as { endpoint: string }[];
    expect(webSubs.map((s) => s.endpoint)).toEqual(['https://push/app-a']);
  });
});
