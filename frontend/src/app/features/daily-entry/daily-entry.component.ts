import { CommonModule } from '@angular/common';
import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { AuthStateService } from '../../core/auth/auth-state.service';
import { NotificationService } from '../../core/notifications/notification.service';
import { EmptyStateComponent } from '../../shared/components/empty-state.component';
import { SkeletonLoaderComponent } from '../../shared/components/skeleton-loader.component';
import { Fertilizer, Plot } from '../../shared/models/domain.models';
import { SmartTitleCasePipe } from '../../shared/pipes/smart-title-case.pipe';
import { formatDateForDisplay, getTodayDate } from '../../shared/utils/local-date.util';
import { DailyEntryService } from './daily-entry.service';
import { DailyEntryItem } from './daily-entry.models';

interface FertilizerControl {
  fertilizer: Fertilizer;
  selected: FormControl<boolean>;
}

@Component({
  selector: 'app-daily-entry',
  standalone: true,
  imports: [
    CommonModule,
    EmptyStateComponent,
    ReactiveFormsModule,
    SkeletonLoaderComponent,
    SmartTitleCasePipe,
  ],
  templateUrl: './daily-entry.component.html',
  styleUrl: './daily-entry.component.scss',
})
export class DailyEntryComponent {
  private readonly entryService = inject(DailyEntryService);
  private readonly authState = inject(AuthStateService);
  private readonly notifications = inject(NotificationService);
  private masterRequestId = 0;
  readonly activeFertilizers = input<Fertilizer[] | null>(null);
  protected readonly farm = this.authState.activeFarm;
  protected readonly canEdit = computed(() => {
    const farmId = this.authState.activeFarm()?.id;
    return this.authState.user()?.farmMemberships?.some(
      (membership) => membership.farm.id === farmId && membership.role === 'SUPERVISOR',
    ) ?? false;
  });

  protected readonly entryForm = new FormGroup({
    entryDate: new FormControl(this.today(), {
      nonNullable: true,
      validators: [Validators.required],
    }),
  });
  protected readonly plots = signal<Plot[]>([]);
  protected readonly allChunksDisabled = signal(false);
  protected readonly plotSelection = signal<Record<string, FormControl<boolean>>>({});
  protected readonly fertilizerControls = signal<FertilizerControl[]>([]);
  protected readonly loading = signal(false);
  protected readonly busy = signal(false);
  protected readonly errorMessage = signal('');
  private readonly formRevision = signal(0);
  protected readonly canSave = computed(() => {
    this.formRevision();
    const selections = this.plotSelection();
    const hasSelectedChunk = this.plots().some((plot) => selections[plot.id]?.value);
    const selectedFertilizers = this.fertilizerControls().filter((control) => control.selected.value);
    return hasSelectedChunk && selectedFertilizers.length > 0;
  });

  constructor() {
    effect(() => {
      const activeFertilizers = this.activeFertilizers();
      if (activeFertilizers !== null) {
        this.setFertilizerControls(activeFertilizers);
      }
    });
    effect(() => {
      const activeFarm = this.authState.activeFarm();
      if (activeFarm) {
        void this.loadMasterData(activeFarm.id);
      }
    });
  }

  protected async save(): Promise<void> {
    this.errorMessage.set('');
    const farm = this.authState.activeFarm();
    const user = this.authState.user();
    if (!this.canEdit()) {
      this.errorMessage.set('Only a farm Supervisor can record daily entries.');
      return;
    }
    if (this.entryForm.invalid || !farm || !user) {
      this.entryForm.markAllAsTouched();
      return;
    }
    const selectedChunks = this.plots();
    const plotSelection = this.plotSelection();
    const fertilizerControls = this.fertilizerControls();
    const chunkIds = selectedChunks
      .filter((plot) => plotSelection[plot.id].value)
      .map((plot) => plot.id);
    if (chunkIds.length === 0) {
      this.errorMessage.set('Select at least one chunk.');
      return;
    }

    const items: DailyEntryItem[] = fertilizerControls
      .filter((control) => control.selected.value)
      .map((control) => ({
        fertilizerId: control.fertilizer.id,
        unit: control.fertilizer.default_unit,
      }));
    if (items.length === 0) {
      this.errorMessage.set('Select at least one fertilizer.');
      return;
    }

    this.busy.set(true);
    try {
      await this.entryService.saveDailyEntries({
        farmId: farm.id,
        entryDate: this.entryForm.controls.entryDate.value,
        chunkIds,
        items,
      });
      for (const selection of Object.values(plotSelection)) {
        selection.reset(false);
      }
      for (const control of fertilizerControls) {
        control.selected.reset(false);
      }
      this.formRevision.update((revision) => revision + 1);
      this.notifications.success('Entry saved. Select another chunk or fertilizer combination for this date.');
    } catch (error) {
      this.errorMessage.set(error instanceof Error ? error.message : 'Could not save this entry.');
    } finally {
      this.busy.set(false);
    }
  }

  protected onFertilizerChange(): void {
    this.formRevision.update((revision) => revision + 1);
  }

  protected allChunksSelected(): boolean {
    const plots = this.plots();
    const selections = this.plotSelection();
    return plots.length > 0 && plots.every((plot) => selections[plot.id]?.value);
  }

  protected toggleAllChunks(): void {
    const selected = !this.allChunksSelected();
    const selections = this.plotSelection();
    for (const plot of this.plots()) {
      selections[plot.id]?.setValue(selected);
    }
    this.refreshFormState();
  }

  protected refreshFormState(): void {
    this.formRevision.update((revision) => revision + 1);
  }

  protected formatEntryDate(value: string): string {
    return formatDateForDisplay(value) ?? 'Select date';
  }

  private async loadMasterData(farmId: string): Promise<void> {
    const requestId = ++this.masterRequestId;
    this.loading.set(true);
    this.errorMessage.set('');
    try {
      const masterData = await this.entryService.getFarmMasterData(
        farmId,
        (fresh) => {
          if (requestId === this.masterRequestId) {
            this.applyMasterData(fresh);
          }
        },
      );
      if (requestId !== this.masterRequestId) {
        return;
      }
      this.applyMasterData(masterData);
    } catch (error) {
      if (requestId === this.masterRequestId) {
        this.errorMessage.set(error instanceof Error ? error.message : 'Could not load farm data.');
      }
    } finally {
      if (requestId === this.masterRequestId) {
        this.loading.set(false);
      }
    }
  }

  private applyMasterData(masterData: Awaited<ReturnType<DailyEntryService['getFarmMasterData']>>): void {
    const previousSelection = this.plotSelection();
    const activePlots = masterData.plots.filter((plot) => plot.is_active);
    const plots = activePlots.filter((plot) => !plot.isDisabled);
    this.allChunksDisabled.set(
      masterData.plots.length > 0 && masterData.plots.every((plot) => plot.isDisabled),
    );
    this.plots.set(plots);
    this.plotSelection.set(Object.fromEntries(
      plots.map((plot) => [
        plot.id,
        new FormControl(previousSelection[plot.id]?.value ?? false, { nonNullable: true }),
      ]),
    ));
    this.setFertilizerControls(this.activeFertilizers() ?? masterData.fertilizers);
    this.formRevision.update((revision) => revision + 1);
  }

  private today(): string {
    return getTodayDate();
  }

  private setFertilizerControls(fertilizers: Fertilizer[]): void {
    const previousSelection = new Map(
      untracked(() => this.fertilizerControls())
        .map((control) => [control.fertilizer.id, control.selected.value]),
    );
    this.fertilizerControls.set(fertilizers.filter((fertilizer) => fertilizer.is_active).map((fertilizer) => ({
      fertilizer,
      selected: new FormControl(previousSelection.get(fertilizer.id) ?? false, { nonNullable: true }),
    })));
    this.formRevision.update((revision) => revision + 1);
  }
}
