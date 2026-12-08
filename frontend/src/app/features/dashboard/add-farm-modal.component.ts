import { Component, EventEmitter, Input, OnInit, Output, inject } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { NotificationService } from '../../core/notifications/notification.service';
import { DigitsOnlyDirective } from '../../shared/directives/digits-only.directive';
import { Farm } from '../../shared/models/domain.models';
import { NormalizeTextDirective } from '../../shared/directives/normalize-text.directive';
import { DashboardService } from './dashboard.service';

@Component({
  selector: 'app-add-farm-modal',
  standalone: true,
  imports: [ReactiveFormsModule, DigitsOnlyDirective, NormalizeTextDirective],
  template: `
    <div class="modal-backdrop" role="presentation" (click)="close(false)">
      <section class="bottom-sheet" role="dialog" aria-modal="true" [attr.aria-label]="farm ? 'Edit farm' : 'Add farm'" (click)="$event.stopPropagation()">
        <header>
          <h2>{{ farm ? 'Edit Farm' : 'Add New Farm' }}</h2>
          <button class="modal-close" type="button" aria-label="Close" title="Close" (click)="close(false)">×</button>
        </header>
        <form [formGroup]="form" (ngSubmit)="submit()" class="modal-form">
          <label>
            <span>Farm name</span>
            <input formControlName="farmName" appNormalizeText placeholder="Green Valley Farm" />
          </label>
          <label>
            <span>Location</span>
            <input formControlName="location" appNormalizeText placeholder="Village / District" />
          </label>
          <label>
            <span>Total area (acres)</span>
            <input formControlName="totalArea" appDigitsOnly type="number" min="0" step="1" placeholder="5" />
          </label>
          <button class="button button-primary button-wide" type="submit" [disabled]="busy || form.invalid">
            {{ busy ? (farm ? 'Saving…' : 'Creating…') : (farm ? 'Save Changes' : 'Create Farm') }}
          </button>
        </form>
      </section>
    </div>
  `,
  styleUrl: './dashboard-modal.component.scss',
})
export class AddFarmModalComponent implements OnInit {
  @Output() closed = new EventEmitter<boolean>();
  @Input() farm: Farm | null = null;

  private readonly dashboard = inject(DashboardService);
  private readonly notifications = inject(NotificationService);
  protected busy = false;
  protected readonly form = new FormGroup({
    farmName: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    location: new FormControl('', { nonNullable: true }),
    totalArea: new FormControl<number | null>(null),
  });

  ngOnInit(): void {
    if (this.farm) {
      this.form.patchValue({
        farmName: this.farm.farm_name,
        location: this.farm.location ?? '',
        totalArea: this.farm.total_area ?? null,
      });
    }
  }

  protected close(created: boolean): void {
    this.closed.emit(created);
  }

  protected async submit(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.busy = true;
    const value = this.form.getRawValue();
    try {
      const input = {
        farmName: value.farmName,
        location: value.location.trim() || null,
        totalArea: value.totalArea,
      };
      if (this.farm) {
        await this.dashboard.updateFarm(this.farm.id, input);
      } else {
        await this.dashboard.createFarm(input);
      }
      this.notifications.success(this.farm ? 'Farm details updated.' : 'Farm created successfully.');
      this.close(true);
    } catch (error) {
      this.notifications.error(
        error instanceof Error ? error.message : `Could not ${this.farm ? 'update' : 'create'} farm.`,
      );
    } finally {
      this.busy = false;
    }
  }
}
