import { Component, EventEmitter, HostListener, Input, OnInit, Output, inject } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { DigitsOnlyDirective } from '../../../shared/directives/digits-only.directive';
import type { Farm } from '../../../shared/models/farm.models';
import { NormalizeTextDirective } from '../../../shared/directives/normalize-text.directive';
import type { AddFarmModalFormControls } from './add-farm-modal.models';
import { AddFarmModalService } from './add-farm-modal.service';

@Component({
  selector: 'app-add-farm-modal',
  standalone: true,
  imports: [ReactiveFormsModule, DigitsOnlyDirective, NormalizeTextDirective],
  templateUrl: './add-farm-modal.component.html',
  styleUrl: './add-farm-modal.component.scss',
})
export class AddFarmModalComponent implements OnInit {
  @Output() closed = new EventEmitter<boolean>();
  @Input() farm: Farm | null = null;

  private readonly addFarmModalService = inject(AddFarmModalService);
  protected busy = false;
  protected readonly form = new FormGroup<AddFarmModalFormControls>({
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

  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    if (!this.busy) {
      this.close(false);
    }
  }

  protected close(created: boolean): void {
    this.closed.emit(created);
  }

  protected async submit(): Promise<void> {
    if (this.busy) {
      return;
    }
    const value = this.form.getRawValue();
    const parsedArea = value.totalArea === null ? NaN : Number(value.totalArea);
    if (this.form.invalid || !Number.isFinite(parsedArea) || parsedArea < 0.01) {
      this.form.markAllAsTouched();
      return;
    }
    this.busy = true;
    try {
      const input = this.addFarmModalService.toInput({ ...value, totalArea: parsedArea });
      await this.addFarmModalService.saveFarm(this.farm, input);
      this.close(true);
    } catch (error) {
      this.addFarmModalService.notifyError(this.farm, error);
    } finally {
      this.busy = false;
    }
  }
}