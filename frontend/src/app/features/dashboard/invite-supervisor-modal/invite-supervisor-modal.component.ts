import { Component, EventEmitter, HostListener, Input, Output, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import type { Farm } from '../../../shared/models/farm.models';
import { NormalizeTextDirective } from '../../../shared/directives/normalize-text.directive';
import { SmartTitleCasePipe } from '../../../shared/pipes/smart-title-case.pipe';
import type { InviteSupervisorFormControls } from './invite-supervisor-modal.models';
import { InviteSupervisorModalService } from './invite-supervisor-modal.service';

@Component({
  selector: 'app-invite-supervisor-modal',
  standalone: true,
  imports: [ReactiveFormsModule, NormalizeTextDirective, SmartTitleCasePipe],
  templateUrl: './invite-supervisor-modal.component.html',
  styleUrl: './invite-supervisor-modal.component.scss',
})
export class InviteSupervisorModalComponent {
  @Input({ required: true }) farm!: Farm;
  @Output() closed = new EventEmitter<void>();
  @Output() invitationSent = new EventEmitter<string>();

  private readonly inviteSupervisorModalService = inject(InviteSupervisorModalService);
  protected readonly busy = signal(false);
  protected readonly submitError = signal('');
  protected readonly form = new FormGroup<InviteSupervisorFormControls>({
    contact: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    name: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(100)] }),
  });

  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    this.close();
  }

  protected close(): void {
    if (!this.busy()) {
      this.submitError.set('');
      this.closed.emit();
    }
  }

  protected async submit(): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.submitError.set('');
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const contact = this.inviteSupervisorModalService.parseContact(
      this.form.controls.contact.value,
    );
    if (!contact) {
      this.submitError.set('Enter a valid email address or mobile number.');
      return;
    }
    this.busy.set(true);
    try {
      await this.inviteSupervisorModalService.sendInvite(
        this.farm.id,
        contact,
        this.form.controls.name.value,
      );
      this.form.reset();
      this.inviteSupervisorModalService.notifySuccess();
      this.invitationSent.emit(contact.value);
    } catch (error) {
      this.submitError.set(this.inviteSupervisorModalService.notifyError(error));
    } finally {
      this.busy.set(false);
    }
  }
}