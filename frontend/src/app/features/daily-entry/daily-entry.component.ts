import { CommonModule } from '@angular/common';
import { Component, computed, effect, ElementRef, inject, input, output, signal, untracked, ViewChild } from '@angular/core';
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
  quantity: FormControl<number | null>;
}

type ChunkSortOrder = 'default' | 'asc' | 'desc';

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
  @ViewChild('chunkSelectAll') private chunkSelectAll?: ElementRef<HTMLInputElement>;
  @ViewChild('fertilizerSelectAll') private fertilizerSelectAll?: ElementRef<HTMLInputElement>;
  readonly stockConsumed = output<Array<{ fertilizerId: string; quantity: number }>>();
  private readonly entryService = inject(DailyEntryService);
  private readonly authState = inject(AuthStateService);
  private readonly notifications = inject(NotificationService);
  private masterRequestId = 0;
  private masterDataFarmId: string | null = null;
  readonly farmFertilizers = input<Fertilizer[] | null>(null);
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
  protected readonly selectablePlots = computed(() =>
    this.plots().filter((plot) => this.isChunkSelectable(plot)),
  );
  protected readonly chunkSortOrder = signal<ChunkSortOrder>('default');
  protected readonly sortedPlots = computed(() => {
    const plots = this.selectablePlots();
    const order = this.chunkSortOrder();
    if (order === 'default') {
      return plots;
    }

    const comparePlots = (a: Plot, b: Plot): number =>
      a.plot_code.localeCompare(b.plot_code, undefined, { numeric: true, sensitivity: 'base' });
    return [...plots].sort(order === 'asc'
      ? comparePlots
      : (a, b) => comparePlots(b, a));
  });
  protected readonly plotSelection = signal<Record<string, FormControl<boolean>>>({});
  protected readonly fertilizerControls = signal<FertilizerControl[]>([]);
  protected readonly fertilizerSortOrder = signal<ChunkSortOrder>('default');
  protected readonly fertilizerSearch = signal('');
  protected readonly sortedFertilizerControls = computed(() => {
    this.formRevision();
    const controls = this.fertilizerControls();
    const order = this.fertilizerSortOrder();
    const search = controls.length > 5 ? this.fertilizerSearch().trim().toLocaleLowerCase() : '';
    const filteredControls = search
      ? controls.filter((control) => control.fertilizer.name.toLocaleLowerCase().includes(search))
      : controls;
    const compareFertilizers = (a: FertilizerControl, b: FertilizerControl): number =>
      a.fertilizer.name.localeCompare(b.fertilizer.name, undefined, { sensitivity: 'base' });
    return [...filteredControls].sort((a, b) => {
      const selectedFirst = Number(b.selected.value) - Number(a.selected.value);
      if (selectedFirst !== 0) {
        return selectedFirst;
      }
      if (order === 'default') {
        return 0;
      }
      return order === 'asc'
        ? compareFertilizers(a, b)
        : compareFertilizers(b, a);
    });
  });
  protected readonly selectableFertilizerControls = computed(() =>
    this.fertilizerControls().filter((control) => control.fertilizer.is_active),
  );
  protected readonly loading = signal(false);
  protected readonly busy = signal(false);
  protected readonly errorMessage = signal('');
  private readonly formRevision = signal(0);
  protected readonly canSave = computed(() => {
    this.formRevision();
    const selections = this.plotSelection();
    const hasSelectedChunk = this.selectablePlots().some((plot) => selections[plot.id]?.value);
    const selectedFertilizers = this.selectableFertilizerControls().filter((control) => control.selected.value);
    return hasSelectedChunk &&
      selectedFertilizers.length > 0 &&
      selectedFertilizers.every((control) =>
        control.quantity.valid && !this.stockPreview(control)?.exceeds,
      );
  });

  constructor() {
    effect(() => {
      const farmFertilizers = this.farmFertilizers();
      if (farmFertilizers !== null) {
        this.setFertilizerControls(farmFertilizers);
      }
    });
    effect(() => {
      const farmId = this.authState.activeFarm()?.id ?? null;
      if (farmId === this.masterDataFarmId) {
        return;
      }
      this.masterDataFarmId = farmId;
      if (farmId) {
        untracked(() => void this.loadMasterData(farmId));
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
    const selectedChunks = this.selectablePlots();
    const plotSelection = this.plotSelection();
    const fertilizerControls = this.selectableFertilizerControls();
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
        quantity: Number(control.quantity.value),
      }));
    if (items.length === 0) {
      this.errorMessage.set('Select at least one fertilizer.');
      return;
    }
    const overdrawn = fertilizerControls.find((control) =>
      control.selected.value && this.stockPreview(control)?.exceeds,
    );
    if (overdrawn) {
      const preview = this.stockPreview(overdrawn);
      this.errorMessage.set(
        `${overdrawn.fertilizer.name} needs ${this.formatStockQuantity(preview?.totalQuantity ?? 0)} ${overdrawn.fertilizer.default_unit}, but only ${this.formatStockQuantity(overdrawn.fertilizer.remainingQuantity)} ${overdrawn.fertilizer.default_unit} remains. Restock or reduce the quantity.`,
      );
      return;
    }

    this.busy.set(true);
    this.syncFertilizerQuantityDisabledState();
    this.formRevision.update((revision) => revision + 1);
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
        control.quantity.reset(0);
      }
      this.formRevision.update((revision) => revision + 1);
      this.stockConsumed.emit(items.map((item) => ({
        fertilizerId: item.fertilizerId,
        quantity: item.quantity * chunkIds.length,
      })));
      this.notifications.success('Entry saved. Select another chunk or fertilizer combination for this date.');
    } catch (error) {
      this.errorMessage.set(error instanceof Error ? error.message : 'Could not save this entry.');
    } finally {
      this.busy.set(false);
      this.syncFertilizerQuantityDisabledState();
      this.formRevision.update((revision) => revision + 1);
    }
  }

  protected onChunkChange(): void {
    this.refreshFormState();
    this.syncChunkSelectAllIndeterminate();
  }

  protected onFertilizerChange(): void {
    this.syncFertilizerQuantityDisabledState();
    this.formRevision.update((revision) => revision + 1);
    this.syncFertilizerSelectAllIndeterminate();
  }

  protected allChunksSelected(): boolean {
    const plots = this.selectablePlots();
    const selections = this.plotSelection();
    return plots.length > 0 && plots.every((plot) => selections[plot.id]?.value);
  }

  protected someChunksSelected(): boolean {
    const selections = this.plotSelection();
    return this.selectablePlots().some((plot) => selections[plot.id]?.value) &&
      !this.allChunksSelected();
  }

  protected toggleAllChunks(): void {
    const selected = !this.allChunksSelected();
    const selections = this.plotSelection();
    for (const plot of this.selectablePlots()) {
      selections[plot.id]?.setValue(selected);
    }
    this.onChunkChange();
  }

  protected allFertilizersSelected(): boolean {
    const controls = this.selectableFertilizerControls();
    return controls.length > 0 && controls.every((control) => control.selected.value);
  }

  protected someFertilizersSelected(): boolean {
    const controls = this.selectableFertilizerControls();
    return controls.some((control) => control.selected.value) && !this.allFertilizersSelected();
  }

  protected toggleAllFertilizers(): void {
    const selected = !this.allFertilizersSelected();
    for (const control of this.selectableFertilizerControls()) {
      control.selected.setValue(selected);
    }
    this.onFertilizerChange();
  }

  protected setChunkSortOrder(order: ChunkSortOrder): void {
    this.chunkSortOrder.set(order);
  }

  protected setFertilizerSortOrder(order: ChunkSortOrder): void {
    this.fertilizerSortOrder.set(order);
  }

  protected refreshFormState(): void {
    this.formRevision.update((revision) => revision + 1);
  }

  protected selectedChunkCount(): number {
    this.formRevision();
    const selection = this.plotSelection();
    return this.selectablePlots().filter((plot) => selection[plot.id]?.value).length;
  }

  protected selectedFertilizerCount(): number {
    this.formRevision();
    return this.selectableFertilizerControls().filter((control) => control.selected.value).length;
  }

  protected saveButtonLabel(): string {
    const chunkCount = this.selectedChunkCount();
    const fertilizerCount = this.selectedFertilizerCount();
    return `Save Entry (${chunkCount} ${chunkCount === 1 ? 'Chunk' : 'Chunks'} • ${fertilizerCount} ${fertilizerCount === 1 ? 'Fertilizer' : 'Fertilizers'})`;
  }

  protected saveHint(): string {
    const missingChunks = this.selectedChunkCount() === 0;
    const missingFertilizers = this.selectedFertilizerCount() === 0;
    if (missingChunks && missingFertilizers) {
      return 'Select at least one chunk and one fertilizer to save.';
    }
    if (missingChunks) {
      return 'Select at least one chunk to save this entry.';
    }
    if (missingFertilizers) {
      return 'Select at least one fertilizer to save this entry.';
    }
    return '';
  }

  protected setFertilizerSearch(event: Event): void {
    const input = event.target;
    if (input instanceof HTMLInputElement) {
      this.fertilizerSearch.set(input.value);
    }
  }

  protected cycleFertilizerSortOrder(): void {
    const nextOrder: Record<ChunkSortOrder, ChunkSortOrder> = {
      default: 'asc',
      asc: 'desc',
      desc: 'default',
    };
    this.fertilizerSortOrder.update((order) => nextOrder[order]);
  }

  protected scrollFocusedInputIntoView(event: FocusEvent): void {
    const input = event.target;
    if (input instanceof HTMLElement && typeof input.scrollIntoView === 'function') {
      input.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }

  protected stockPreview(control: FertilizerControl): {
    chunkCount: number;
    quantityPerChunk: number;
    totalQuantity: number;
    remainingAfter: number | null;
    exceeds: boolean;
  } | null {
    this.formRevision();
    if (!control.selected.value) {
      return null;
    }
    const chunkCount = this.selectedChunkCount();
    const quantityPerChunk = Number(control.quantity.value);
    if (chunkCount === 0 || !Number.isFinite(quantityPerChunk) || quantityPerChunk <= 0) {
      return null;
    }
    const totalQuantity = quantityPerChunk * chunkCount;
    const stockTracked = control.fertilizer.totalQuantity > 0;
    return {
      chunkCount,
      quantityPerChunk,
      totalQuantity,
      remainingAfter: stockTracked
        ? Math.max(0, control.fertilizer.remainingQuantity - totalQuantity)
        : null,
      exceeds: stockTracked && totalQuantity > control.fertilizer.remainingQuantity + 1e-8,
    };
  }

  protected stockLevelClass(fertilizer: Fertilizer): string {
    if (fertilizer.totalQuantity <= 0) {
      return 'stock-untracked';
    }
    if (fertilizer.remainingQuantity <= 0) {
      return 'stock-empty';
    }
    return fertilizer.remainingQuantity / fertilizer.totalQuantity < 0.2
      ? 'stock-low'
      : 'stock-healthy';
  }

  protected formatStockQuantity(value: number): string {
    return new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(value);
  }

  protected formatEntryDate(value: string): string {
    return formatDateForDisplay(value) ?? 'Select date';
  }

  protected isChunkSelectable(plot: Plot): boolean {
    return plot.is_active && !plot.isDisabled;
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
    const plots = masterData.plots;
    this.plots.set(plots);
    this.plotSelection.set(Object.fromEntries(
      plots.map((plot) => [
        plot.id,
        new FormControl({
          value: this.isChunkSelectable(plot) ? previousSelection[plot.id]?.value ?? false : false,
          disabled: !this.isChunkSelectable(plot),
        }, { nonNullable: true }),
      ]),
    ));
    this.setFertilizerControls(this.farmFertilizers() ?? masterData.fertilizers);
    this.formRevision.update((revision) => revision + 1);
  }

  private today(): string {
    return getTodayDate();
  }

  private setFertilizerControls(fertilizers: Fertilizer[]): void {
    const previousControls = new Map(
      untracked(() => this.fertilizerControls()).map((control) => [control.fertilizer.id, control]),
    );
    this.fertilizerControls.set(fertilizers.filter((fertilizer) => fertilizer.is_active).map((fertilizer) => {
      const previous = previousControls.get(fertilizer.id);
      const selected = fertilizer.is_active ? previous?.selected.value ?? false : false;
      return {
        fertilizer,
        selected: new FormControl({
          value: selected,
          disabled: !fertilizer.is_active,
        }, { nonNullable: true }),
        quantity: new FormControl<number | null>({
          value: previous?.quantity.value ?? 0,
          disabled: !selected || this.busy(),
        }, {
          validators: [
            Validators.required,
            Validators.min(0.01),
            Validators.max(99999999.99),
            Validators.pattern(/^\d+(?:\.\d{1,2})?$/),
          ],
        }),
      };
    }));
    this.syncFertilizerQuantityDisabledState();
    this.formRevision.update((revision) => revision + 1);
    this.syncFertilizerSelectAllIndeterminate();
  }

  private syncFertilizerQuantityDisabledState(): void {
    for (const control of this.fertilizerControls()) {
      const shouldBeDisabled = !control.fertilizer.is_active || !control.selected.value || this.busy();
      if (shouldBeDisabled && control.quantity.enabled) {
        control.quantity.disable({ emitEvent: false });
      } else if (!shouldBeDisabled && control.quantity.disabled) {
        control.quantity.enable({ emitEvent: false });
      }
    }
  }

  private syncFertilizerSelectAllIndeterminate(): void {
    const checkbox = this.fertilizerSelectAll?.nativeElement;
    if (checkbox) {
      checkbox.indeterminate = this.someFertilizersSelected();
    }
  }

  private syncChunkSelectAllIndeterminate(): void {
    const checkbox = this.chunkSelectAll?.nativeElement;
    if (checkbox) {
      checkbox.indeterminate = this.someChunksSelected();
    }
  }
}
