import { inject, Injectable } from '@angular/core';
import { NotificationService } from '../../../core/notifications/notification.service';
import { FarmsDataService } from '../../farms/data-access/farms-data.service';
import type { InviteSupervisorContact } from './invite-supervisor-modal.models';

@Injectable({ providedIn: 'root' })
export class InviteSupervisorModalService {
  private readonly farmsData = inject(FarmsDataService);
  private readonly notifications = inject(NotificationService);

  parseContact(value: string): InviteSupervisorContact | null {
    const contact = value.trim();
    const email = contact.includes('@') ? contact : null;
    const mobile = email ? null : contact;
    if (
      (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) ||
      (mobile && !/^\+?[\d\s()-]{8,20}$/.test(mobile))
    ) {
      return null;
    }
    return { value: contact, email, mobile };
  }

  async sendInvite(
    farmId: string,
    contact: InviteSupervisorContact,
    name: string,
  ): Promise<void> {
    await this.farmsData.inviteSupervisor(farmId, {
      email: contact.email,
      mobile: contact.mobile,
      name: name.trim() || null,
    });
  }

  notifySuccess(): void {
    this.notifications.success('Supervisor invited! They can accept it from the Invitations tab.');
  }

  notifyError(error: unknown): string {
    const message = error instanceof Error ? error.message : 'Could not invite supervisor.';
    this.notifications.error(message);
    return message;
  }
}
