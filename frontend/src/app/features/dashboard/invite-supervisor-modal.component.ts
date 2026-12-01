import { Component, EventEmitter, Input, Output, inject, OnInit } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Farm, FarmInvitation } from '../../shared/models/domain.models';
import { NotificationService } from '../../core/notifications/notification.service';
import { NormalizeTextDirective } from '../../shared/directives/normalize-text.directive';
import { SmartTitleCasePipe } from '../../shared/pipes/smart-title-case.pipe';
import { LowerCasePipe } from '@angular/common';
import { DashboardService } from './dashboard.service';

@Component({
  selector: 'app-invite-supervisor-modal',
  standalone: true,
  imports: [ReactiveFormsModule, NormalizeTextDirective, SmartTitleCasePipe, LowerCasePipe],
  template: `
    <div class="modal-backdrop" role="presentation" (click)="close()">
      <section class="bottom-sheet invite-sheet" role="dialog" aria-modal="true" aria-label="Invite Supervisor" (click)="$event.stopPropagation()">
        <header>
          <div>
            <p class="eyebrow">Invite Supervisor</p>
            <h2>{{ farm?.farm_name | smartTitleCase }}</h2>
          </div>
          <button class="modal-close" type="button" aria-label="Close" (click)="close()">×</button>
        </header>
        <form [formGroup]="form" (ngSubmit)="submit()" class="modal-form">
          <label>
            <span>Supervisor email</span>
            <input formControlName="email" appNormalizeText type="email" placeholder="supervisor@example.com" />
          </label>
          <label>
            <span>Role</span>
            <input class="role-field" value="SUPERVISOR" readonly />
          </label>
          <button class="button button-primary button-wide" type="submit" [disabled]="busy">
            {{ busy ? 'Sending…' : 'Send Invitation' }}
          </button>
        </form>
        @if (invitations.length) {
          <div class="invitation-list">
            <h3>Existing invitations</h3>
            @for (invitation of invitations; track invitation.id) {
              <div class="invitation-row">
                <div><strong>{{ invitation.invitee_email | lowercase }}</strong><span>{{ invitation.status }}</span></div>
                @if (invitation.status === 'PENDING') {
                  <button
                    class="text-button"
                    type="button"
                    [disabled]="revokingInvitationId === invitation.id"
                    (click)="revoke(invitation)"
                  >
                    {{ revokingInvitationId === invitation.id ? 'Cancelling…' : 'Cancel' }}
                  </button>
                }
              </div>
            }
          </div>
        }
      </section>
    </div>
  `,
  styleUrl: './dashboard-modal.component.scss',
})
export class InviteSupervisorModalComponent implements OnInit {
  @Input({ required: true }) farm!: Farm;
  @Output() closed = new EventEmitter<void>();

  private readonly dashboard = inject(DashboardService);
  private readonly notifications = inject(NotificationService);
  protected busy = false;
  protected revokingInvitationId: string | null = null;
  protected invitations: FarmInvitation[] = [];
  protected readonly form = new FormGroup({
    email: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.email] }),
  });

  async ngOnInit(): Promise<void> {
    await this.loadInvitations();
  }

  protected close(): void {
    if (!this.busy) {
      this.closed.emit();
    }
  }

  protected async submit(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.busy = true;
    try {
      await this.dashboard.inviteSupervisor(this.farm.id, this.form.controls.email.value);
      this.notifications.success('Supervisor invitation sent.');
      this.form.reset();
      await this.loadInvitations();
    } catch (error) {
      this.notifications.error(error instanceof Error ? error.message : 'Could not send invitation.');
    } finally {
      this.busy = false;
    }
  }

  protected async revoke(invitation: FarmInvitation): Promise<void> {
    if (this.revokingInvitationId) {
      return;
    }
    this.revokingInvitationId = invitation.id;
    try {
      await this.dashboard.revokeInvitation(invitation.id);
      this.notifications.success('Invitation cancelled.');
      await this.loadInvitations();
    } catch (error) {
      this.notifications.error(error instanceof Error ? error.message : 'Could not cancel invitation.');
    } finally {
      this.revokingInvitationId = null;
    }
  }

  private async loadInvitations(): Promise<void> {
    try {
      this.invitations = await this.dashboard.getFarmInvitations(this.farm.id);
    } catch (error) {
      this.notifications.error(error instanceof Error ? error.message : 'Could not load invitations.');
    }
  }
}
