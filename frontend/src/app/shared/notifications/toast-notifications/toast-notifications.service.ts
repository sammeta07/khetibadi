import { computed, inject, Injectable } from '@angular/core';
import { NotificationService } from '../../../core/notifications/notification.service';
import type { ToastNotificationModel } from './toast-notifications.models';

@Injectable({ providedIn: 'root' })
export class ToastNotificationsService {
  private readonly notificationService = inject(NotificationService);

  readonly notifications = computed<ToastNotificationModel[]>(() =>
    this.notificationService.notifications().map((notification) => ({
      ...notification,
      icon: notification.type === 'success' ? '✓' : '!',
    })),
  );

  dismiss(id: number): void {
    this.notificationService.dismiss(id);
  }
}
