import { GoneException, NotFoundException } from '@nestjs/common';
import {
  assertOrderLinkActive,
  isOrderLinkExpired,
  ORDER_LINK_EXPIRED_CODE,
  ORDER_LINK_TTL_MS,
} from './order-link';
import { StoreOrdersController } from '../../infrastructure/controllers/store-orders.controller';
import { PaymentsController } from '../../../payments/infrastructure/controllers/payments.controller';

const HOUR = 60 * 60 * 1000;
const ago = (ms: number) => new Date(Date.now() - ms);

describe('link do pedido do cliente: 24 h', () => {
  it('vale até 24 h depois da criação', () => {
    expect(ORDER_LINK_TTL_MS).toBe(24 * HOUR);
    expect(isOrderLinkExpired(ago(23 * HOUR))).toBe(false);
    expect(isOrderLinkExpired(ago(25 * HOUR))).toBe(true);
    expect(isOrderLinkExpired(null)).toBe(false);
  });
});

describe('GET /store/orders/:id', () => {
  const order = (createdAt: Date) => ({
    id: 'o1',
    orderNumber: 1234,
    storeId: 'store-A',
    customerName: 'Fulano',
    customerPhone: '67999990000',
    street: 'Rua X',
    createdAt,
    items: [{ productName: 'Pod', costPrice: 10 }],
  });

  const makeController = (found: unknown, storeId = 'store-A') => {
    const detail = {
      execute: jest
        .fn()
        .mockImplementation(async (_id: string, sid?: string) => {
          if (
            !found ||
            (sid && (found as { storeId: string }).storeId !== sid)
          ) {
            throw new NotFoundException('Order not found');
          }
          return found;
        }),
    };
    const tenant = { getStoreId: () => storeId };
    const controller = new StoreOrdersController(
      {} as any,
      detail as any,
      {} as any,
      tenant as any,
    );
    return { controller, detail };
  };

  it('pedido com 23 h abre normal e sem custo dos itens', async () => {
    const { controller, detail } = makeController(order(ago(23 * HOUR)));
    const result = (await controller.getById('o1')) as any;
    expect(detail.execute).toHaveBeenCalledWith('o1', 'store-A');
    expect(result.customerName).toBe('Fulano');
    expect(result.items[0].costPrice).toBeUndefined();
  });

  it('pedido com 25 h dá 410 só com o número, sem dados pessoais', async () => {
    const { controller } = makeController(order(ago(25 * HOUR)));
    const err = await controller.getById('o1').catch((e) => e);
    expect(err).toBeInstanceOf(GoneException);
    const body = err.getResponse();
    expect(body).toMatchObject({
      code: ORDER_LINK_EXPIRED_CODE,
      orderNumber: 1234,
    });
    expect(JSON.stringify(body)).not.toMatch(/Fulano|67999990000|Rua X|Pod/);
  });

  it('pedido da loja A pelo domínio da loja B não é encontrado', async () => {
    const { controller } = makeController(order(ago(1 * HOUR)), 'store-B');
    await expect(controller.getById('o1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});

describe('pagamentos públicos recusam pedido com link vencido', () => {
  const makePayments = (createdAt: Date | null) => {
    const prisma = {
      order: {
        findFirst: jest
          .fn()
          .mockResolvedValue(createdAt ? { createdAt, orderNumber: 77 } : null),
      },
    };
    const paymentsService = {
      createOnlineCheckout: jest.fn().mockResolvedValue({ url: 'ok' }),
      checkOrderStatus: jest.fn().mockResolvedValue({ status: 'PAID' }),
      handleWebhook: jest.fn().mockResolvedValue({ ok: true }),
    };
    const mp = {
      createPix: jest.fn().mockResolvedValue({ qr: 'ok' }),
      createCard: jest.fn().mockResolvedValue({ ok: true }),
    };
    const tenant = { getStoreId: () => 'store-A' };
    const controller = new PaymentsController(
      paymentsService as any,
      mp as any,
      tenant as any,
      prisma as any,
    );
    return { controller, paymentsService, mp, prisma };
  };

  it('Pix, cartão, checkout e consulta de status: 410 e nada é cobrado', async () => {
    const { controller, paymentsService, mp, prisma } = makePayments(
      ago(25 * HOUR),
    );
    await expect(controller.createMercadoPagoPix('o1')).rejects.toBeInstanceOf(
      GoneException,
    );
    await expect(
      controller.createMercadoPagoCard('o1', {} as any),
    ).rejects.toBeInstanceOf(GoneException);
    await expect(controller.createCheckout('o1', {})).rejects.toBeInstanceOf(
      GoneException,
    );
    await expect(controller.checkStatus('o1', {})).rejects.toBeInstanceOf(
      GoneException,
    );
    expect(mp.createPix).not.toHaveBeenCalled();
    expect(mp.createCard).not.toHaveBeenCalled();
    expect(paymentsService.createOnlineCheckout).not.toHaveBeenCalled();
    expect(prisma.order.findFirst.mock.calls[0][0].where).toEqual({
      id: 'o1',
      storeId: 'store-A',
    });
  });

  it('pedido recente segue normal', async () => {
    const { controller, mp } = makePayments(ago(2 * HOUR));
    await expect(controller.createMercadoPagoPix('o1')).resolves.toEqual({
      qr: 'ok',
    });
    expect(mp.createPix).toHaveBeenCalled();
  });

  it('webhook não passa pela regra (pagamento atrasado continua sendo registrado)', async () => {
    const { controller, paymentsService, prisma } = makePayments(
      ago(30 * HOUR),
    );
    await controller.handleWebhook('infinitepay', {}, {});
    expect(paymentsService.handleWebhook).toHaveBeenCalled();
    expect(prisma.order.findFirst).not.toHaveBeenCalled();
  });

  it('assertOrderLinkActive deixa a rota tratar pedido inexistente', async () => {
    const prisma = { order: { findFirst: jest.fn().mockResolvedValue(null) } };
    await expect(assertOrderLinkActive(prisma, 'x')).resolves.toBeUndefined();
  });
});
