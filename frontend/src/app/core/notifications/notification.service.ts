import { Injectable, signal } from '@angular/core';

export interface AppNotification {
  id: number;
  message: string;
  type: 'success' | 'error';
}

@Injectable({ providedIn: 'root' })
export class NotificationService {
  private nextId = 1;
  private readonly timers = new Map<number, ReturnType<typeof setTimeout>>();

  readonly notifications = signal<readonly AppNotification[]>([]);
  readonly successNotificationsEnabled = signal(
    typeof localStorage === 'undefined' ||
      localStorage.getItem('khetibadi-success-notifications') !== 'false',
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
    const timer = this.timers.get(id);
    if (timer !== undefined) {
      clearTimeout(timer);
      this.timers.delete(id);
    }
    this.notifications.update((items) => items.filter((item) => item.id !== id));
  }

  dismissAll(): void {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
    this.notifications.set([]);
  }

  setSuccessNotificationsEnabled(enabled: boolean): void {
    this.successNotificationsEnabled.set(enabled);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('khetibadi-success-notifications', String(enabled));
    }
  }

  private add(message: string, type: AppNotification['type']): void {
    const normalizedMessage = message.trim();
    if (!normalizedMessage) {
      return;
    }
    if (
      this.notifications().some(
        (notification) =>
          notification.type === type && notification.message === normalizedMessage,
      )
    ) {
      return;
    }
    const notification: AppNotification = {
      id: this.nextId++,
      message: normalizedMessage,
      type,
    };
    this.notifications.update((items) => [...items, notification]);
    const timer = setTimeout(
      () => this.dismiss(notification.id),
      type === 'error' ? 6000 : 3000,
    );
    this.timers.set(notification.id, timer);
  }
}