import { Component, EventEmitter, Input, Output, inject, OnInit, signal } from '@angular/core';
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
          @if (submitError()) {
            <div class="notice notice-error" role="alert">{{ submitError() }}</div>
          }
          <button class="button button-primary button-wide" type="submit" [disabled]="busy()">
            {{ busy() ? 'Creating invitation…' : 'Invite Supervisor' }}
          </button>
        </form>
        @if (invitations().length) {
          <div class="invitation-list">
            <h3>Existing invitations</h3>
            @for (invitation of invitations(); track invitation.id) {
              <div class="invitation-row">
                <div><strong>{{ invitation.invitee_email | lowercase }}</strong><span>{{ invitation.status }}</span></div>
                @if (invitation.status === 'PENDING') {
                  <button
                    class="text-button"
                    type="button"
                    [disabled]="revokingInvitationId() === invitation.id"
                    (click)="revoke(invitation)"
                  >
                    {{ revokingInvitationId() === invitation.id ? 'Cancelling…' : 'Cancel' }}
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
  @Output() invitationSent = new EventEmitter<string>();

  private readonly dashboard = inject(DashboardService);
  private readonly notifications = inject(NotificationService);
  protected readonly busy = signal(false);
  protected readonly submitError = signal('');
  protected readonly revokingInvitationId = signal<string | null>(null);
  protected readonly invitations = signal<FarmInvitation[]>([]);
  protected readonly form = new FormGroup({
    email: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.email] }),
  });

  async ngOnInit(): Promise<void> {
    await this.loadInvitations();
  }

  protected close(): void {
    if (!this.busy()) {
      this.closed.emit();
    }
  }

  protected async submit(): Promise<void> {
    if (this.busy()) {
      return;
    }
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const email = this.form.controls.email.value.trim();
    this.submitError.set('');
    this.busy.set(true);
    try {
      await this.dashboard.inviteSupervisor(this.farm.id, email);
      this.form.reset();
      this.notifications.success('Supervisor invited! They can accept it from their Invites tab.');
      this.invitationSent.emit(email);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not invite supervisor.';
      this.submitError.set(message);
      this.notifications.error(message);
    } finally {
      this.busy.set(false);
    }
  }

  protected async revoke(invitation: FarmInvitation): Promise<void> {
    if (this.revokingInvitationId()) {
      return;
    }
    this.revokingInvitationId.set(invitation.id);
    try {
      await this.dashboard.revokeInvitation(invitation.id);
      this.notifications.success('Invitation cancelled.');
      await this.loadInvitations();
    } catch (error) {
      this.notifications.error(error instanceof Error ? error.message : 'Could not cancel invitation.');
    } finally {
      this.revokingInvitationId.set(null);
    }
  }

  private async loadInvitations(): Promise<void> {
    try {
      this.invitations.set(await this.dashboard.getFarmInvitations(this.farm.id));
    } catch (error) {
      this.notifications.error(error instanceof Error ? error.message : 'Could not load invitations.');
    }
  }
}
