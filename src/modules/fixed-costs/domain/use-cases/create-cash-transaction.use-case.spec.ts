import { BadRequestException } from '@nestjs/common';
import { CreateCashTransactionUseCase } from './create-cash-transaction.use-case';

describe('CreateCashTransactionUseCase (fixed-costs)', () => {
  let useCase: CreateCashTransactionUseCase;
  let mockRepository: any;
  let mockPrisma: any;
  let mockEventsGateway: any;

  beforeEach(() => {
    mockRepository = {
      findActiveCashRegister: jest.fn().mockResolvedValue({ id: 'reg-1' }),
      createTransaction: jest.fn().mockImplementation((data) => Promise.resolve({ id: 'tx-1', ...data })),
    };
    mockPrisma = {
      cashRegister: {
        findUnique: jest.fn().mockResolvedValue({ id: 'reg-1', storeId: 'store-123' }),
      },
    };
    mockEventsGateway = {
      notifyOrderUpdated: jest.fn(),
    };

    useCase = new CreateCashTransactionUseCase(
      mockRepository,
      mockPrisma,
      mockEventsGateway,
    );
  });

  it('deve criar transação manual e notificar a loja via notifyOrderUpdated', async () => {
    const input = {
      cashRegisterId: 'reg-1',
      type: 'ENTRY' as const,
      amount: 150,
      description: 'Suprimento de troco',
      category: 'GENERAL',
    };

    const result = await useCase.execute(input);

    expect(mockRepository.createTransaction).toHaveBeenCalledWith(
      expect.objectContaining({
        cashRegisterId: 'reg-1',
        type: 'ENTRY',
        amount: 150,
        description: 'Suprimento de troco',
      }),
    );
    expect(mockEventsGateway.notifyOrderUpdated).toHaveBeenCalledWith({
      id: 'cash_transaction_created',
      storeId: 'store-123',
    });
    expect(result.id).toBe('tx-1');
  });

  it('deve rejeitar se o valor for menor ou igual a zero', async () => {
    await expect(
      useCase.execute({
        cashRegisterId: 'reg-1',
        type: 'ENTRY',
        amount: 0,
        description: 'Zero',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('deve rejeitar se o caixa não for o ativo', async () => {
    await expect(
      useCase.execute({
        cashRegisterId: 'reg-outro',
        type: 'ENTRY',
        amount: 50,
        description: 'Teste',
      }),
    ).rejects.toThrow(BadRequestException);
  });
});
