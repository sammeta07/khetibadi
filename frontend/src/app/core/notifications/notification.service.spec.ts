import { NotificationService } from './notification.service';

describe('NotificationService', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('dismisses success notifications after three seconds', () => {
    vi.useFakeTimers();
    const service = new NotificationService();

    service.success('Saved.');
    expect(service.notifications()).toHaveLength(1);

    vi.advanceTimersByTime(2999);
    expect(service.notifications()).toHaveLength(1);

    vi.advanceTimersByTime(1);
    expect(service.notifications()).toHaveLength(0);
  });

  it('shows only one active notification for repeated identical errors', () => {
    const service = new NotificationService();

    service.error('Sign in before using this operation.');
    service.error('Sign in before using this operation.');

    expect(service.notifications()).toHaveLength(1);
    expect(service.notifications()[0].message).toBe('Sign in before using this operation.');
  });

  it('can turn off success notices without suppressing errors', () => {
    const service = new NotificationService();
    service.setSuccessNotificationsEnabled(false);

    service.success('Saved.');
    service.error('Request failed.');

    expect(service.notifications().map((notification) => notification.type)).toEqual(['error']);
  });

  it('dismisses all notifications on sign-out', () => {
    const service = new NotificationService();
    service.error('Request failed.');
    service.success('Saved.');

    service.dismissAll();

    expect(service.notifications()).toEqual([]);
  });
});
