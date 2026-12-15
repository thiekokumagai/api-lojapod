import { UpdateOrderUseCase } from './update-order.use-case';
import { Order } from '../entities/order.entity';

const makeSut = (existingOrder: Order) => {
  const ordersRepository = {
    findById: jest.fn().mockResolvedValue(existingOrder),
    updateWithStockAdjustment: jest
      .fn()
      .mockImplementation((_id: string, order: Order) =>
        Promise.resolve(order),
      ),
  };
  const useCase = new UpdateOrderUseCase(
    ordersRepository as never,
    { execute: jest.fn() } as never,
    { findById: jest.fn(), update: jest.fn() } as never,
    { emitNovoPedido: jest.fn() } as never,
    { notifyNewOrder: jest.fn(), notifyCatalogRefresh: jest.fn() } as never,
    { getStoreId: jest.fn().mockReturnValue('store-1') } as never,
    { get: jest.fn().mockResolvedValue(null) } as never,
    {} as never,
  );
  const saved = () =>
    (
      ordersRepository.updateWithStockAdjustment.mock.calls[0] as [
        string,
        Order,
      ]
    )[1];
  return { useCase, saved };
};

describe('UpdateOrderUseCase — Indique e Ganhe na edição do pedido', () => {
  // Pedido feito com código de indicação (R$ 10) + R$ 5 de crédito: 100 + 8 de frete − 15 = 93
  const referralOrder = () =>
    new Order({
      id: 'order-1',
      storeId: 'store-1',
      status: 'PENDING',
      customerName: 'Cliente',
      customerPhone: '67999999999',
      itemsTotal: 100,
      freight: 8,
      totalOrder: 93,
      referralCodeUsed: 'AMIGO10',
      referralDiscount: 10,
      referralCreditUsed: 5,
      items: [],
    });

  it('editar sem total pronto: o total recalculado mantém o desconto e o crédito da indicação', async () => {
    const { useCase, saved } = makeSut(referralOrder());
    await useCase.execute('order-1', { itemsTotal: 120, freight: 8 });
    expect(saved().totalOrder).toBe(113);
    expect(saved()).toMatchObject({
      referralCodeUsed: 'AMIGO10',
      referralDiscount: 10,
      referralCreditUsed: 5,
    });
  });

  it('o corpo da edição não apaga nem troca a indicação gravada (sem novo uso nem estorno)', async () => {
    const { useCase, saved } = makeSut(referralOrder());
    await useCase.execute('order-1', {
      itemsTotal: 100,
      freight: 8,
      referralCodeUsed: null,
      referralDiscount: 0,
      referralCreditUsed: 50,
    });
    expect(saved()).toMatchObject({
      referralCodeUsed: 'AMIGO10',
      referralDiscount: 10,
      referralCreditUsed: 5,
      totalOrder: 93,
    });
  });

  it('pedido reduzido abaixo do desconto: o total fica em zero, nunca negativo', async () => {
    const { useCase, saved } = makeSut(referralOrder());
    await useCase.execute('order-1', { itemsTotal: 6, freight: 0 });
    expect(saved().totalOrder).toBe(0);
  });

  it('total enviado pela tela de edição continua valendo', async () => {
    const { useCase, saved } = makeSut(referralOrder());
    await useCase.execute('order-1', {
      itemsTotal: 120,
      freight: 8,
      totalOrder: 113,
    });
    expect(saved().totalOrder).toBe(113);
  });
});
