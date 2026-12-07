import { Component, EventEmitter, Input, Output, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Farm } from '../../shared/models/domain.models';
import { NotificationService } from '../../core/notifications/notification.service';
import { NormalizeTextDirective } from '../../shared/directives/normalize-text.directive';
import { SmartTitleCasePipe } from '../../shared/pipes/smart-title-case.pipe';
import { DashboardService } from './dashboard.service';

@Component({
  selector: 'app-invite-supervisor-modal',
  standalone: true,
  imports: [ReactiveFormsModule, NormalizeTextDirective, SmartTitleCasePipe],
  template: `
    <div class="modal-backdrop" role="presentation" (click)="close()">
      <section class="bottom-sheet invite-sheet" role="dialog" aria-modal="true" aria-label="Invite Supervisor" (click)="$event.stopPropagation()">
        <header>
          <div>
            <p class="eyebrow">Invite Supervisor</p>
            <h2>{{ farm?.farm_name | smartTitleCase }}</h2>
          </div>
          <button class="modal-close" type="button" aria-label="Close" title="Close" (click)="close()">×</button>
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
      </section>
    </div>
  `,
  styleUrl: './dashboard-modal.component.scss',
})
export class InviteSupervisorModalComponent {
  @Input({ required: true }) farm!: Farm;
  @Output() closed = new EventEmitter<void>();
  @Output() invitationSent = new EventEmitter<string>();

  private readonly dashboard = inject(DashboardService);
  private readonly notifications = inject(NotificationService);
  protected readonly busy = signal(false);
  protected readonly submitError = signal('');
  protected readonly form = new FormGroup({
    email: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.email] }),
  });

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
      this.notifications.success('Supervisor invited! They can accept it from the Invitations tab.');
      this.invitationSent.emit(email);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not invite supervisor.';
      this.submitError.set(message);
      this.notifications.error(message);
    } finally {
      this.busy.set(false);
    }
  }

}
