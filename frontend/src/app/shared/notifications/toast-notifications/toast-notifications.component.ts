import { Component, inject } from '@angular/core';
import { ToastNotificationsService } from './toast-notifications.service';

@Component({
  selector: 'app-toast-notifications',
  standalone: true,
  templateUrl: './toast-notifications.component.html',
  styleUrl: './toast-notifications.component.scss',
})
export class ToastNotificationsComponent {
  protected readonly toastNotifications = inject(ToastNotificationsService);
}
