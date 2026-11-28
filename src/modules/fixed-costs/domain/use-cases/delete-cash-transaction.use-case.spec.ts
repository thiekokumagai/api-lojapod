import { NotFoundException } from '@nestjs/common';
import { DeleteCashTransactionUseCase } from './delete-cash-transaction.use-case';

describe('DeleteCashTransactionUseCase (fixed-costs)', () => {
  let useCase: DeleteCashTransactionUseCase;
  let mockRepository: any;
  let mockPrisma: any;
  let mockEventsGateway: any;

  beforeEach(() => {
    mockRepository = {
      findTransactionById: jest.fn().mockResolvedValue({
        id: 'tx-1',
        cashRegisterId: 'reg-1',
        amount: 50,
        description: 'Retirada',
        category: 'GENERAL',
        type: 'OUTFLOW',
      }),
      findActiveCashRegister: jest.fn().mockResolvedValue({ id: 'reg-1' }),
      deleteTransaction: jest.fn().mockResolvedValue({ id: 'tx-1' }),
    };
    mockPrisma = {
      courierTransaction: {
        findMany: jest.fn().mockResolvedValue([]),
        delete: jest.fn().mockResolvedValue({}),
      },
      cashRegister: {
        findUnique: jest.fn().mockResolvedValue({ id: 'reg-1', storeId: 'store-123' }),
      },
    };
    mockEventsGateway = {
      notifyOrderUpdated: jest.fn(),
    };

    useCase = new DeleteCashTransactionUseCase(
      mockRepository,
      mockPrisma,
      mockEventsGateway,
    );
  });

  it('deve deletar transação manual e notificar a loja via notifyOrderUpdated', async () => {
    const result = await useCase.execute('tx-1');

    expect(mockRepository.deleteTransaction).toHaveBeenCalledWith('tx-1');
    expect(mockEventsGateway.notifyOrderUpdated).toHaveBeenCalledWith({
      id: 'cash_transaction_deleted',
      storeId: 'store-123',
    });
    expect(result).toEqual({ id: 'tx-1' });
  });

  it('deve lançar NotFoundException se a transação não existir', async () => {
    mockRepository.findTransactionById.mockResolvedValue(null);
    await expect(useCase.execute('tx-inexistente')).rejects.toThrow(NotFoundException);
  });
});
