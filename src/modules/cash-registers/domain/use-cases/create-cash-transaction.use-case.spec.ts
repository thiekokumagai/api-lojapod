import { NotFoundException } from '@nestjs/common';
import { CreateCashTransactionUseCase } from './create-cash-transaction.use-case';

describe('CreateCashTransactionUseCase (cash-registers)', () => {
  let useCase: CreateCashTransactionUseCase;
  let mockRepo: any;
  let mockPrisma: any;
  let mockEventsGateway: any;

  beforeEach(() => {
    mockRepo = {
      findById: jest.fn().mockResolvedValue({
        id: 'reg-1',
        storeId: 'store-abc',
      }),
    };
    mockPrisma = {
      cashTransaction: {
        create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'tx-99', ...data })),
      },
    };
    mockEventsGateway = {
      notifyOrderUpdated: jest.fn(),
    };

    useCase = new CreateCashTransactionUseCase(
      mockRepo,
      mockPrisma,
      mockEventsGateway,
    );
  });

  it('deve criar transação e notificar a sala da loja', async () => {
    const res = await useCase.execute({
      cashRegisterId: 'reg-1',
      type: 'ENTRY',
      amount: 100,
      description: 'Entrada manual',
    });

    expect(mockRepo.findById).toHaveBeenCalledWith('reg-1');
    expect(mockPrisma.cashTransaction.create).toHaveBeenCalled();
    expect(mockEventsGateway.notifyOrderUpdated).toHaveBeenCalledWith({
      id: 'cash_transaction_created',
      storeId: 'store-abc',
    });
    expect(res.id).toBe('tx-99');
    expect(res.amount).toBe(100);
  });

  it('deve falhar se caixa não existir', async () => {
    mockRepo.findById.mockResolvedValue(null);
    await expect(
      useCase.execute({
        cashRegisterId: 'reg-x',
        type: 'ENTRY',
        amount: 50,
        description: 'Teste',
      }),
    ).rejects.toThrow(NotFoundException);
  });
});
