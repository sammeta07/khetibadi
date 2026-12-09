import { Injectable, signal } from '@angular/core';

export interface AppNotification {
  id: number;
  message: string;
  type: 'success' | 'error';
}

@Injectable({ providedIn: 'root' })
export class NotificationService {
  private nextId = 1;
  readonly notifications = signal<readonly AppNotification[]>([]);
  readonly successNotificationsEnabled = signal(
    typeof localStorage === 'undefined' || localStorage.getItem('khetibadi-success-notifications') !== 'false',
  );

  success(message: string): void {
    if (!this.successNotificationsEnabled()) {
      return;
    }
    this.add(message, 'success');
  }

  error(message: string): void {
    this.add(message, 'error');
  }

  dismiss(id: number): void {
    this.notifications.update((items) => items.filter((item) => item.id !== id));
  }

  dismissAll(): void {
    this.notifications.set([]);
  }

  setSuccessNotificationsEnabled(enabled: boolean): void {
    this.successNotificationsEnabled.set(enabled);
    localStorage.setItem('khetibadi-success-notifications', String(enabled));
  }

  private add(message: string, type: AppNotification['type']): void {
    if (this.notifications().some((notification) =>
      notification.type === type && notification.message === message,
    )) {
      return;
    }
    const notification = { id: this.nextId++, message, type };
    this.notifications.update((items) => [...items, notification]);
    window.setTimeout(() => this.dismiss(notification.id), type === 'error' ? 6000 : 3000);
  }
}
