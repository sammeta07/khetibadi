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
            <span>Farm name <small class="required-marker" aria-hidden="true">*</small></span>
            <input
              formControlName="farmName"
              appNormalizeText
              placeholder="Green Valley Farm"
              maxlength="150"
              required
              [attr.aria-invalid]="form.controls.farmName.touched && form.controls.farmName.invalid"
              [attr.aria-describedby]="form.controls.farmName.touched && form.controls.farmName.invalid ? 'farm-name-error' : null"
            />
            @if (form.controls.farmName.touched && form.controls.farmName.invalid) {
              <small id="farm-name-error" class="field-error" role="alert">
                {{ form.controls.farmName.hasError('maxlength') ? 'Farm name must be 150 characters or fewer.' : 'Farm name is required.' }}
              </small>
            }
          </label>
          <label>
            <span>Location <small class="required-marker" aria-hidden="true">*</small></span>
            <input
              formControlName="location"
              appNormalizeText
              placeholder="Village / District"
              maxlength="150"
              required
              [attr.aria-invalid]="form.controls.location.touched && form.controls.location.invalid"
              [attr.aria-describedby]="form.controls.location.touched && form.controls.location.invalid ? 'farm-location-error' : null"
            />
            @if (form.controls.location.touched && form.controls.location.invalid) {
              <small id="farm-location-error" class="field-error" role="alert">
                {{ form.controls.location.hasError('maxlength') ? 'Location must be 150 characters or fewer.' : 'Location is required.' }}
              </small>
            }
          </label>
          <label>
            <span>Total area (acres) <small class="required-marker" aria-hidden="true">*</small></span>
            <input
              formControlName="totalArea"
              appDigitsOnly
              [allowDecimal]="true"
              type="number"
              min="0.01"
              step="0.01"
              placeholder="0"
              required
              [attr.aria-invalid]="form.controls.totalArea.touched && form.controls.totalArea.invalid"
              [attr.aria-describedby]="form.controls.totalArea.touched && form.controls.totalArea.invalid ? 'farm-area-error' : null"
            />
            @if (form.controls.totalArea.touched && form.controls.totalArea.invalid) {
              <small id="farm-area-error" class="field-error" role="alert">
                Enter a valid area greater than 0.
              </small>
            }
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
    farmName: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(/\S/), Validators.maxLength(150)],
    }),
    location: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(/\S/), Validators.maxLength(150)],
    }),
    totalArea: new FormControl<number | null>(null, {
      validators: [Validators.required, Validators.min(0.01)],
    }),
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
    const value = this.form.getRawValue();
    const totalArea = value.totalArea;
    if (this.form.invalid || totalArea === null) {
      this.form.markAllAsTouched();
      return;
    }
    this.busy = true;
    try {
      const input = {
        farmName: value.farmName.trim(),
        location: value.location.trim(),
        totalArea,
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
