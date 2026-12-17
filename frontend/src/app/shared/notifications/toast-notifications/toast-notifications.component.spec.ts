import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { AppNotification } from '../../../core/notifications/notification.service';
import { NotificationService } from '../../../core/notifications/notification.service';
import { ToastNotificationsComponent } from './toast-notifications.component';

describe('ToastNotificationsComponent', () => {
  it('renders notification type and dismisses the selected notification', async () => {
    const notifications = signal<readonly AppNotification[]>([
      { id: 1, message: 'Saved successfully', type: 'success' },
      { id: 2, message: 'Could not save', type: 'error' },
    ]);
    const dismiss = vi.fn();

    await TestBed.configureTestingModule({
      imports: [ToastNotificationsComponent],
      providers: [
        {
          provide: NotificationService,
          useValue: { notifications, dismiss },
        },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(ToastNotificationsComponent);
    fixture.detectChanges();

    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('.toast-success .toast-icon')?.textContent?.trim()).toBe('✓');
    expect(element.querySelector('.toast-error .toast-icon')?.textContent?.trim()).toBe('!');
    expect(element.querySelectorAll('.toast')).toHaveLength(2);
    element.querySelector<HTMLButtonElement>('.toast-error .toast-close')?.click();
    expect(dismiss).toHaveBeenCalledWith(2);
  });
});
