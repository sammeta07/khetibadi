import type { AppNotification } from '../../../core/notifications/notification.service';

export interface ToastNotificationModel extends AppNotification {
  icon: '✓' | '!';
}
