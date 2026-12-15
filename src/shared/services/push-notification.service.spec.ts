import * as webpush from 'web-push';
import { PushNotificationService } from './push-notification.service';

jest.mock('web-push', () => ({
  setVapidDetails: jest.fn(),
  sendNotification: jest.fn().mockResolvedValue({}),
}));

describe('PushNotificationService — web push', () => {
  const env = process.env.VAPID_PUBLIC_KEY;
  beforeAll(() => {
    process.env.VAPID_PUBLIC_KEY = 'test-public-key';
  });
  afterAll(() => {
    process.env.VAPID_PUBLIC_KEY = env;
  });

  it('mesmo endpoint salvo em dois usuários recebe o pedido uma vez só', async () => {
    const send = webpush.sendNotification as jest.Mock;
    send.mockClear();
    const service = new PushNotificationService(
      { get: jest.fn().mockResolvedValue(null) } as never,
      {} as never,
    );

    await service.sendNotifications(
      [],
      'Oba! Chegou pedido',
      'Pedido nº #8838',
      { orderId: 'o1' },
      [
        { endpoint: 'https://push/app-a' },
        { endpoint: 'https://push/app-a' },
        { endpoint: 'https://push/app-c' },
      ],
    );
    // sendNotifications dispara sem aguardar o envio
    await new Promise((resolve) => setImmediate(resolve));

    const endpoints = send.mock.calls.map(
      (call: [{ endpoint: string }]) => call[0].endpoint,
    );
    expect(endpoints).toEqual(['https://push/app-a', 'https://push/app-c']);
  });
});
