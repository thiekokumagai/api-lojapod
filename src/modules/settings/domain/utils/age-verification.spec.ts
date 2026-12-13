import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { UpdateSettingsUseCase } from '../use-cases/update-settings.use-case';
import type { GetSettingsUseCase } from '../use-cases/get-settings.use-case';
import { UpdateSettingsDto } from '../../infrastructure/dtos/update-settings.dto';
import { StoreSettingsController } from '../../infrastructure/controllers/store-settings.controller';
import { PUBLIC_STORE_SETTINGS_FIELDS } from './public-store-settings';

type Saved = { ageVerificationEnabled?: boolean };

describe('ageVerificationEnabled (loja com produtos para maiores de 18 anos)', () => {
  const makeSut = (existing: Record<string, unknown> | null) => {
    const repo = {
      get: jest.fn().mockResolvedValue(existing),
      save: jest.fn().mockImplementation((s: unknown) => Promise.resolve(s)),
    };
    // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
    const uc = new UpdateSettingsUseCase(repo as any);
    const saved = () => (repo.save.mock.calls[0] as [Saved])[0];
    return { uc, saved };
  };

  it('vem desligado por padrão (loja sem configuração ou sem o campo)', async () => {
    const fresh = makeSut(null);
    await fresh.uc.execute({ storeName: 'Loja' });
    expect(fresh.saved().ageVerificationEnabled).toBe(false);

    const old = makeSut({ storeName: 'Loja' });
    await old.uc.execute({ storeName: 'Outra' });
    expect(old.saved().ageVerificationEnabled).toBe(false);
  });

  it('o admin liga e desliga; sem o campo mantém o salvo', async () => {
    const on = makeSut({ storeName: 'Loja', ageVerificationEnabled: false });
    await on.uc.execute({ ageVerificationEnabled: true });
    expect(on.saved().ageVerificationEnabled).toBe(true);

    const keep = makeSut({ storeName: 'Loja', ageVerificationEnabled: true });
    await keep.uc.execute({ storeName: 'Outra' });
    expect(keep.saved().ageVerificationEnabled).toBe(true);

    const off = makeSut({ storeName: 'Loja', ageVerificationEnabled: true });
    await off.uc.execute({ ageVerificationEnabled: false });
    expect(off.saved().ageVerificationEnabled).toBe(false);
  });

  it('o DTO aceita booleano e recusa outro tipo', async () => {
    const errorsFor = (value: unknown) =>
      validate(
        plainToInstance(UpdateSettingsDto, { ageVerificationEnabled: value }),
        { whitelist: true, forbidNonWhitelisted: true },
      );
    expect(await errorsFor(true)).toHaveLength(0);
    expect(await errorsFor('sim')).not.toHaveLength(0);
  });

  it('sai no endpoint público para a vitrine', async () => {
    expect(PUBLIC_STORE_SETTINGS_FIELDS).toContain('ageVerificationEnabled');
    const useCase = {
      execute: jest
        .fn()
        .mockResolvedValue({ storeName: 'Loja', ageVerificationEnabled: true }),
    };
    const controller = new (StoreSettingsController as unknown as new (
      ...args: unknown[]
    ) => StoreSettingsController)(
      useCase as unknown as GetSettingsUseCase,
      {},
      {},
    );
    const result = (await controller.getStoreSettings()) as unknown as Saved;
    expect(result.ageVerificationEnabled).toBe(true);
  });
});
