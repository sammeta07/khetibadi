import { CommonModule } from '@angular/common';
import { Component, effect, inject } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { AuthStateService } from '../../core/auth/auth-state.service';
import { Fertilizer, Plot } from '../../shared/models/domain.models';
import { getTodayDate } from '../../shared/utils/local-date.util';
import { DailyEntryService } from './daily-entry.service';

interface FertilizerControl {
  fertilizer: Fertilizer;
  selected: FormControl<boolean>;
  quantity: FormControl<string>;
  unit: FormControl<string>;
}

@Component({
  selector: 'app-daily-entry',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule],
  templateUrl: './daily-entry.component.html',
})
export class DailyEntryComponent {
  private readonly entryService = inject(DailyEntryService);
  private readonly authState = inject(AuthStateService);
  private masterRequestId = 0;
  protected readonly farm = this.authState.activeFarm;

  protected readonly entryForm = new FormGroup({
    entryDate: new FormControl(this.today(), {
      nonNullable: true,
      validators: [Validators.required],
    }),
    notes: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(1000)] }),
  });
  protected readonly noFertilizerApplied = new FormControl(false, { nonNullable: true });
  protected plots: Plot[] = [];
  protected plotSelection: Record<string, FormControl<boolean>> = {};
  protected fertilizerControls: FertilizerControl[] = [];
  protected loading = false;
  protected busy = false;
  protected errorMessage = '';
  protected successMessage = '';

  constructor() {
    effect(() => {
      const activeFarm = this.authState.activeFarm();
      if (activeFarm) {
        void this.loadMasterData(activeFarm.id);
      }
    });
  }

  protected async save(): Promise<void> {
    this.errorMessage = '';
    this.successMessage = '';
    const farm = this.authState.activeFarm();
    const user = this.authState.user();
    if (this.entryForm.invalid || !farm || !user) {
      this.entryForm.markAllAsTouched();
      return;
    }
    const plotIds = this.plots
      .filter((plot) => this.plotSelection[plot.id].value)
      .map((plot) => plot.id);
    if (plotIds.length === 0) {
      this.errorMessage = 'Select at least one plot.';
      return;
    }

    const items: Array<{ fertilizer_id: string; quantity: number; unit: string }> = [];
    for (const control of this.fertilizerControls) {
      if (!control.selected.value) {
        continue;
      }
      const quantity = control.quantity.value.trim();
      if (!/^\d+(\.\d{1,2})?$/.test(quantity)) {
        this.errorMessage = `Enter a quantity for ${control.fertilizer.name} with at most two decimals.`;
        return;
      }
      items.push({
        fertilizer_id: control.fertilizer.id,
        quantity: Number(quantity),
        unit: control.unit.value.trim() || control.fertilizer.default_unit,
      });
    }
    if (
      this.fertilizerControls.length > 0 &&
      items.length === 0 &&
      !this.noFertilizerApplied.value
    ) {
      this.errorMessage = 'Select a fertilizer or mark “No fertilizer applied”.';
      return;
    }

    this.busy = true;
    try {
      await this.entryService.saveDailyEntries({
        farmId: farm.id,
        entryDate: this.entryForm.controls.entryDate.value,
        plotIds,
        items,
        notes: this.entryForm.controls.notes.value.trim() || null,
      });
      for (const selection of Object.values(this.plotSelection)) {
        selection.reset(false);
      }
      for (const control of this.fertilizerControls) {
        control.selected.reset(false);
        control.quantity.reset('');
      }
      this.noFertilizerApplied.reset(false);
      this.entryForm.controls.notes.reset('');
      this.successMessage = items.length
        ? 'Entry saved. Select another plot or fertilizer combination for this date.'
        : 'No-fertilizer entry saved.';
    } catch (error) {
      this.errorMessage = error instanceof Error ? error.message : 'Could not save this entry.';
    } finally {
      this.busy = false;
    }
  }

  protected onNoFertilizerChange(): void {
    if (this.noFertilizerApplied.value) {
      for (const control of this.fertilizerControls) {
        control.selected.reset(false);
        control.quantity.reset('');
      }
    }
  }

  protected onFertilizerChange(control: FertilizerControl): void {
    if (control.selected.value) {
      this.noFertilizerApplied.setValue(false);
    }
  }

  private async loadMasterData(farmId: string): Promise<void> {
    const requestId = ++this.masterRequestId;
    this.loading = true;
    this.errorMessage = '';
    try {
      const masterData = await this.entryService.getFarmMasterData(farmId);
      if (requestId !== this.masterRequestId) {
        return;
      }
      this.plots = masterData.plots.filter((plot) => plot.is_active);
      this.plotSelection = Object.fromEntries(
        this.plots.map((plot) => [plot.id, new FormControl(false, { nonNullable: true })]),
      );
      this.fertilizerControls = masterData.fertilizers.filter((fertilizer) => fertilizer.is_active).map((fertilizer) => ({
        fertilizer,
        selected: new FormControl(false, { nonNullable: true }),
        quantity: new FormControl('', {
          nonNullable: true,
          validators: [Validators.pattern(/^\d+(\.\d{1,2})?$/)],
        }),
        unit: new FormControl(fertilizer.default_unit, { nonNullable: true }),
      }));
    } catch (error) {
      if (requestId === this.masterRequestId) {
        this.errorMessage = error instanceof Error ? error.message : 'Could not load farm data.';
      }
    } finally {
      if (requestId === this.masterRequestId) {
        this.loading = false;
      }
    }
  }

  private today(): string {
    return getTodayDate();
  }
}
