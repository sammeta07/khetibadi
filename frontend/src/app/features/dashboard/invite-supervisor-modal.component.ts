import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, OnInit, Output, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Farm } from '../../shared/models/domain.models';
import { NotificationService } from '../../core/notifications/notification.service';
import { NormalizeTextDirective } from '../../shared/directives/normalize-text.directive';
import { SmartTitleCasePipe } from '../../shared/pipes/smart-title-case.pipe';
import { DashboardService } from './dashboard.service';

@Component({
  selector: 'app-invite-supervisor-modal',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, NormalizeTextDirective, SmartTitleCasePipe],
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
          <div class="invite-intro">
            <h3>Invite New Supervisor</h3>
            <p>Send an invite and assign chunks for daily entry.</p>
          </div>
          <label>
            <span>Email or mobile number <small class="required-marker" aria-hidden="true">*</small></span>
            <input
              formControlName="contact"
              appNormalizeText
              type="text"
              autocomplete="email"
              placeholder="suresh.verma@email.com or 9425512044"
              required
            />
          </label>
          <label>
            <span>Supervisor name</span>
            <input formControlName="name" appNormalizeText maxlength="100" placeholder="Supervisor name" />
          </label>
          <fieldset class="invite-chunks">
            <legend>Assign active chunks <small class="required-marker" aria-hidden="true">*</small></legend>
            @if (loadingChunks()) {
              <p class="invite-hint" role="status">Loading active chunks…</p>
            } @else if (chunks().length) {
              @for (chunk of chunks(); track chunk.id) {
                <label class="invite-chunk-option" [class.selected]="isChunkSelected(chunk.id)">
                  <input
                    type="checkbox"
                    [checked]="isChunkSelected(chunk.id)"
                    [disabled]="busy()"
                    (change)="toggleChunk(chunk.id, $event)"
                  />
                  <span>
                    <strong>Chunk {{ chunk.chunkCode | uppercase }}</strong>
                    @if (chunk.areaSize != null) {
                      <small>{{ chunk.areaSize }} Acres</small>
                    }
                  </span>
                </label>
              }
            } @else {
              <p class="invite-hint">Add an active chunk to this farm before inviting a supervisor.</p>
            }
          </fieldset>
          <p class="invite-hint">The supervisor can record daily entries only for the selected chunks.</p>
          @if (submitError()) {
            <div class="notice notice-error" role="alert">{{ submitError() }}</div>
          }
          <button class="button button-primary button-wide" type="submit" [disabled]="busy()">
            {{ busy() ? 'Sending invite…' : 'Send Invite to Supervisor' }}
          </button>
        </form>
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
  protected readonly loadingChunks = signal(true);
  protected readonly submitError = signal('');
  protected readonly chunks = signal<Array<{ id: string; chunkCode: string; areaSize: number | null }>>([]);
  protected readonly selectedChunkIds = signal<ReadonlySet<string>>(new Set());
  protected readonly form = new FormGroup({
    contact: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    name: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(100)] }),
  });

  ngOnInit(): void {
    void this.loadChunks();
  }

  protected isChunkSelected(chunkId: string): boolean {
    return this.selectedChunkIds().has(chunkId);
  }

  protected toggleChunk(chunkId: string, event: Event): void {
    const selected = (event.target as HTMLInputElement).checked;
    this.selectedChunkIds.update((current) => {
      const next = new Set(current);
      if (selected) {
        next.add(chunkId);
      } else {
        next.delete(chunkId);
      }
      return next;
    });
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
    const contact = this.form.controls.contact.value.trim();
    const email = contact.includes('@') ? contact : null;
    const mobile = email ? null : contact;
    if (
      (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) ||
      (mobile && !/^\+?[\d\s()-]{8,20}$/.test(mobile))
    ) {
      this.submitError.set('Enter a valid email address or mobile number.');
      return;
    }
    if (!this.selectedChunkIds().size) {
      this.submitError.set('Select at least one active chunk.');
      return;
    }
    this.submitError.set('');
    this.busy.set(true);
    try {
      await this.dashboard.inviteSupervisor(this.farm.id, {
        email,
        mobile,
        name: this.form.controls.name.value.trim() || null,
        chunkIds: [...this.selectedChunkIds()],
      });
      this.form.reset();
      this.selectedChunkIds.set(new Set());
      this.notifications.success('Supervisor invited! They can accept it from the Invitations tab.');
      this.invitationSent.emit(contact);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not invite supervisor.';
      this.submitError.set(message);
      this.notifications.error(message);
    } finally {
      this.busy.set(false);
    }
  }

  private async loadChunks(): Promise<void> {
    this.loadingChunks.set(true);
    this.submitError.set('');
    try {
      const chunks = await this.dashboard.getFarmChunks(this.farm.id);
      this.chunks.set(chunks);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not load active farm chunks.';
      this.submitError.set(message);
      this.notifications.error(message);
    } finally {
      this.loadingChunks.set(false);
    }
  }

}
