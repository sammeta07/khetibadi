import { Component, inject } from '@angular/core';
import { NotificationService } from '../../core/notifications/notification.service';

@Component({
  selector: 'app-toast-notifications',
  standalone: true,
  styleUrl: './toast-notifications.component.scss',
  template: `
    <div class="toast-region" aria-live="polite" aria-atomic="false">
      @for (notification of notifications.notifications(); track notification.id) {
        <div
          class="toast"
          [class.toast-success]="notification.type === 'success'"
          [class.toast-error]="notification.type === 'error'"
          role="status"
        >
          <span class="toast-icon" aria-hidden="true">
            {{ notification.type === 'success' ? '✓' : '!' }}
          </span>
          <span class="toast-message">{{ notification.message }}</span>
          <button
            class="toast-close"
            type="button"
            aria-label="Dismiss notification"
            (click)="notifications.dismiss(notification.id)"
          >
            ×
          </button>
        </div>
      }
    </div>
  `,
})
export class ToastNotificationsComponent {
  protected readonly notifications = inject(NotificationService);
}
