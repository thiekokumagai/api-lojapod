import { PrintGateway } from './print.gateway';

const STORE_A = '11111111-1111-4111-8111-111111111111';

function makeClient(
  auth: Record<string, unknown> = {},
  query: Record<string, unknown> = {},
) {
  return {
    id: 'sock-1',
    data: {} as Record<string, unknown>,
    handshake: { auth, query },
    join: jest.fn(),
    emit: jest.fn(),
    disconnect: jest.fn(),
  } as any;
}

function makeGateway(store: { id: string; title: string } | null = null) {
  const prisma = {
    store: { findFirst: jest.fn().mockResolvedValue(store) },
    order: {
      findMany: jest.fn().mockResolvedValue([]),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
  };
  const gateway = new PrintGateway(prisma as any);
  gateway.server = { to: jest.fn(() => ({ emit: jest.fn() })) } as any;
  return { gateway, prisma };
}

describe('PrintGateway - acesso do agente de impressão', () => {
  it('só store_id, sem token: recusa e não entra na sala da loja', async () => {
    const { gateway, prisma } = makeGateway({ id: STORE_A, title: 'Loja A' });
    const client = makeClient({}, { store_id: STORE_A });
    await gateway.handleConnection(client);
    expect(client.join).not.toHaveBeenCalled();
    expect(client.emit).toHaveBeenCalledWith('auth_error', expect.anything());
    expect(client.disconnect).toHaveBeenCalled();
    expect(prisma.order.findMany).not.toHaveBeenCalled();
  });

  it('conexão sem token e sem store_id (painel, vitrine) é ignorada, sem desconectar', async () => {
    const { gateway } = makeGateway();
    const client = makeClient({ accessToken: 'jwt' });
    await gateway.handleConnection(client);
    expect(client.join).not.toHaveBeenCalled();
    expect(client.disconnect).not.toHaveBeenCalled();
  });

  it('token inválido: recusa', async () => {
    const { gateway } = makeGateway(null);
    const client = makeClient({ token: 'ERRADO' });
    await gateway.handleConnection(client);
    expect(client.join).not.toHaveBeenCalled();
    expect(client.disconnect).toHaveBeenCalled();
  });

  it('token válido: entra na sala da loja do token, mesmo com store_id de outra loja', async () => {
    const { gateway, prisma } = makeGateway({ id: STORE_A, title: 'Loja A' });
    const client = makeClient({ token: 'abc123' }, { store_id: 'outra-loja' });
    await gateway.handleConnection(client);
    expect(client.join).toHaveBeenCalledTimes(1);
    expect(client.join).toHaveBeenCalledWith(`loja_${STORE_A}`);
    expect(client.data.printStoreId).toBe(STORE_A);
    expect(prisma.order.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { storeId: STORE_A, isPrinted: false },
      }),
    );
  });

  it('marcar_como_impresso só atualiza pedido da loja do agente', async () => {
    const { gateway, prisma } = makeGateway();
    const client = makeClient();
    client.data.printStoreId = STORE_A;
    await gateway.handleMarcarComoImpresso(client, 'pedido-1');
    expect(prisma.order.updateMany).toHaveBeenCalledWith({
      where: { id: 'pedido-1', storeId: STORE_A },
      data: { isPrinted: true },
    });
  });

  it('marcar_como_impresso sem agente autenticado não faz nada', async () => {
    const { gateway, prisma } = makeGateway();
    await gateway.handleMarcarComoImpresso(makeClient(), 'pedido-1');
    expect(prisma.order.updateMany).not.toHaveBeenCalled();
  });
});

describe('PrintGateway - fidelidade no cupom', () => {
  const status = { programType: 'FREE_PRODUCT', orderEarned: true };

  function setup(pending: unknown[] = []) {
    const emit = jest.fn();
    const prisma = {
      store: {
        findFirst: jest.fn().mockResolvedValue({ id: STORE_A, title: 'A' }),
      },
      order: { findMany: jest.fn().mockResolvedValue(pending) },
    };
    const loyalty = {
      getOrderLoyaltyStatus: jest.fn().mockResolvedValue(status),
    };
    const gateway = new PrintGateway(prisma as any, loyalty as any);
    gateway.server = { to: jest.fn(() => ({ emit })) } as any;
    return { gateway, emit, loyalty };
  }

  const flush = () => new Promise((r) => setImmediate(r));

  it('pedido pendente ao reconectar a impressora sai com o status de fidelidade', async () => {
    const pedido = { id: 'p1', customerPhone: '66999990000', storeId: STORE_A };
    const { gateway, emit, loyalty } = setup([pedido]);
    await gateway.handleConnection(makeClient({ token: 'abc' }));
    await flush();
    expect(loyalty.getOrderLoyaltyStatus).toHaveBeenCalledWith(
      '66999990000',
      STORE_A,
      pedido,
    );
    expect(emit).toHaveBeenCalledWith('novo_pedido_imprimir', {
      ...pedido,
      loyaltyStatus: status,
    });
  });

  it('quem já mandou a fidelidade (criação, reimpressão) não recalcula', async () => {
    const { gateway, emit, loyalty } = setup();
    gateway.emitNovoPedido(STORE_A, { id: 'p2', loyaltyStatus: null });
    await flush();
    expect(loyalty.getOrderLoyaltyStatus).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith('novo_pedido_imprimir', {
      id: 'p2',
      loyaltyStatus: null,
    });
  });
});
