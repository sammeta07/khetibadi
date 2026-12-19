import { CommonModule } from '@angular/common';
import { Component, computed, effect, ElementRef, inject, input, output, signal, untracked, ViewChild } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { AuthStateService } from '../../core/auth/auth-state.service';
import { NotificationService } from '../../core/notifications/notification.service';
import { EmptyStateComponent } from '../../shared/components/empty-state/empty-state.component';
import { SkeletonLoaderComponent } from '../../shared/components/skeleton-loader/skeleton-loader.component';
import { Plot } from '../../shared/models/chunk.models';
import { Fertilizer } from '../../shared/models/fertilizer.models';
import { SmartTitleCasePipe } from '../../shared/pipes/smart-title-case.pipe';
import { formatDateForDisplay, getTodayDate } from '../../shared/utils/local-date.util';
import { DailyEntryService } from './daily-entry.service';
import { DailyEntryItem } from './daily-entry.models';
import { GodownStock } from '../farm-workspace/godown/godown.service';

interface FertilizerControl {
  fertilizer: Fertilizer;
  selected: FormControl<boolean>;
  quantity: FormControl<number | null>;
}

interface GodownEntryControl {
  stock: GodownStock;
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
  readonly godownInputCostConsumed = output<Array<{ chunkId: string; totalCost: number }>>();
  private readonly entryService = inject(DailyEntryService);
  private readonly authState = inject(AuthStateService);
  private readonly notifications = inject(NotificationService);
  private masterRequestId = 0;
  private masterDataFarmId: string | null = null;
  readonly farmFertilizers = input<Fertilizer[] | null>(null);
  protected readonly farm = this.authState.activeFarm;
  protected readonly canEdit = computed(() => {
    const farmId = this.authState.activeFarm()?.id;
    const user = this.authState.user();
    return Boolean(user?.ownedFarms.some((farm) => farm.id === farmId)) || (user?.farmMemberships?.some(
      (membership) => membership.farm.id === farmId && membership.role === 'SUPERVISOR',
    ) ?? false);
  });

  protected readonly entryForm = new FormGroup({
    entryDate: new FormControl(this.today(), {
      nonNullable: true,
      validators: [Validators.required],
    }),
  });
  protected readonly plots = signal<Plot[]>([]);
  protected readonly chunkSortOrder = signal<ChunkSortOrder>('default');
  protected readonly sortedPlots = computed(() => {
    const plots = this.plots();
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
  protected readonly godownControls = signal<GodownEntryControl[]>([]);
  protected readonly godownSearch = signal('');
  protected readonly selectedGodownControls = computed(() => {
    this.formRevision();
    return this.godownControls().filter((control) => control.selected.value);
  });
  protected readonly availableGodownControls = computed(() => {
    this.formRevision();
    const search = this.godownSearch().trim().toLocaleLowerCase();
    return this.godownControls().filter((control) =>
      !control.selected.value &&
      (!search ||
        control.stock.name.toLocaleLowerCase().includes(search) ||
        (control.stock.variety?.toLocaleLowerCase().includes(search) ?? false)),
    );
  });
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
    const hasSelectedChunk = this.plots().some((plot) => selections[plot.id]?.value);
    const selectedFertilizers = this.selectableFertilizerControls().filter((control) => control.selected.value);
    const selectedGodown = this.selectedGodownControls();
    return hasSelectedChunk &&
      selectedFertilizers.length + selectedGodown.length > 0 &&
      selectedFertilizers.every((control) =>
        control.quantity.valid && !this.stockPreview(control)?.exceeds,
      ) &&
      selectedGodown.every((control) =>
        control.quantity.valid && !this.godownStockPreview(control)?.exceeds,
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
    if (this.busy()) {
      return;
    }
    this.errorMessage.set('');
    const farm = this.authState.activeFarm();
    const user = this.authState.user();
    if (!this.canEdit()) {
      this.errorMessage.set('Only the farm owner or an assigned Supervisor can record daily entries.');
      return;
    }
    if (this.entryForm.invalid || !farm || !user) {
      this.entryForm.markAllAsTouched();
      return;
    }
    const selectedChunks = this.plots();
    const plotSelection = this.plotSelection();
    const fertilizerControls = this.selectableFertilizerControls();
    const chunkIds = selectedChunks
      .filter((plot) => plotSelection[plot.id]?.value)
      .map((plot) => plot.id);
    if (chunkIds.length === 0) {
      this.errorMessage.set('Select at least one chunk.');
      return;
    }

    const items: DailyEntryItem[] = [
      ...fertilizerControls
        .filter((control) => control.selected.value)
        .map((control) => ({
          fertilizerId: control.fertilizer.id,
          unit: control.fertilizer.default_unit,
          quantity: Number(control.quantity.value),
        })),
      ...this.selectedGodownControls().map((control) => ({
        godownItemId: control.stock.itemId,
        unit: control.stock.unit,
        quantity: Number(control.quantity.value),
      })),
    ];
    if (items.length === 0) {
      this.errorMessage.set('Select at least one fertilizer or Godown item.');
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
    const overdrawnGodownItem = this.selectedGodownControls().find((control) =>
      this.godownStockPreview(control)?.exceeds,
    );
    if (overdrawnGodownItem) {
      const preview = this.godownStockPreview(overdrawnGodownItem);
      this.errorMessage.set(
        `${this.godownItemLabel(overdrawnGodownItem.stock)} needs ${this.formatStockQuantity(preview?.totalQuantity ?? 0)} ${overdrawnGodownItem.stock.unit}, but only ${this.formatStockQuantity(overdrawnGodownItem.stock.availableQty)} ${overdrawnGodownItem.stock.unit} is available.`,
      );
      return;
    }

    this.busy.set(true);
    this.syncFertilizerQuantityDisabledState();
    this.syncGodownQuantityDisabledState();
    this.formRevision.update((revision) => revision + 1);
    try {
      await this.entryService.saveDailyEntries({
        farmId: farm.id,
        entryDate: this.entryForm.controls.entryDate.value,
        chunkIds,
        items,
      });
      const selectedGodown = this.selectedGodownControls();
      this.godownInputCostConsumed.emit(chunkIds.map((chunkId) => ({
        chunkId,
        totalCost: selectedGodown.reduce(
          (total, control) => total + Number(control.quantity.value) * control.stock.avgUnitCost,
          0,
        ),
      })));

      // Update local Godown availableQty immediately so subsequent entries see accurate stock
      const consumedByGodownId = new Map(
        selectedGodown.map((control) => [
          control.stock.itemId,
          Number(control.quantity.value) * chunkIds.length,
        ]),
      );
      for (const selection of Object.values(plotSelection)) {
        selection.reset(false);
      }
      for (const control of fertilizerControls) {
        control.selected.reset(false);
        control.quantity.reset(0);
      }
      for (const control of this.godownControls()) {
        const consumed = consumedByGodownId.get(control.stock.itemId);
        if (consumed) {
          control.stock = {
            ...control.stock,
            availableQty: Math.max(0, control.stock.availableQty - consumed),
            usedQty: control.stock.usedQty + consumed,
          };
        }
        control.selected.reset(false);
        control.quantity.reset(0);
      }
      this.formRevision.update((revision) => revision + 1);
      this.stockConsumed.emit(items.filter((item) => item.fertilizerId !== undefined).map((item) => ({
        fertilizerId: item.fertilizerId!,
        quantity: item.quantity * chunkIds.length,
      })));
      this.notifications.success('Entry saved. Select another chunk or fertilizer combination for this date.');
    } catch (error) {
      this.errorMessage.set(error instanceof Error ? error.message : 'Could not save this entry.');
    } finally {
      this.busy.set(false);
      this.syncFertilizerQuantityDisabledState();
      this.syncGodownQuantityDisabledState();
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

  protected godownCategoryLabel(category: string): string {
    switch (category) {
      case 'FERTILIZER': return 'Fertilizer';
      case 'FERTILIZER_PESTICIDE': return 'Fertilizers & Pesticides';
      case 'FIELD_SUPPLY': return 'Field Supplies';
      default: return category;
    }
  }

  protected godownItemLabel(stock: GodownStock): string {
    return stock.variety ? `${stock.name} (${stock.variety})` : stock.name;
  }

  protected allChunksSelected(): boolean {
    const plots = this.plots();
    const selections = this.plotSelection();
    return plots.length > 0 && plots.every((plot) => selections[plot.id]?.value);
  }

  protected someChunksSelected(): boolean {
    const selections = this.plotSelection();
    return this.plots().some((plot) => selections[plot.id]?.value) &&
      !this.allChunksSelected();
  }

  protected toggleAllChunks(): void {
    const selected = !this.allChunksSelected();
    const selections = this.plotSelection();
    for (const plot of this.plots()) {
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

  protected onFertilizerQuantityFocus(control: FertilizerControl, event: FocusEvent): void {
    if (control.quantity.value === 0) {
      control.quantity.setValue(null);
      this.refreshFormState();
    }
    this.scrollFocusedInputIntoView(event);
  }

  protected onFertilizerQuantityBlur(control: FertilizerControl): void {
    if (control.quantity.value === null) {
      control.quantity.setValue(0);
      this.refreshFormState();
    }
  }

  protected onGodownQuantityFocus(control: GodownEntryControl, event: FocusEvent): void {
    if (control.quantity.value === 0) {
      control.quantity.setValue(null);
      this.refreshFormState();
    }
    this.scrollFocusedInputIntoView(event);
  }

  protected onGodownQuantityBlur(control: GodownEntryControl): void {
    if (control.quantity.value === null) {
      control.quantity.setValue(0);
      this.refreshFormState();
    }
  }

  protected selectedChunkCount(): number {
    this.formRevision();
    const selection = this.plotSelection();
    return this.plots().filter((plot) => selection[plot.id]?.value).length;
  }

  protected selectedFertilizerCount(): number {
    this.formRevision();
    return this.selectableFertilizerControls().filter((control) => control.selected.value).length;
  }

  protected saveButtonLabel(): string {
    const chunkCount = this.selectedChunkCount();
    const itemCount = this.selectedFertilizerCount() + this.selectedGodownControls().length;
    return `Save Entry (${chunkCount} ${chunkCount === 1 ? 'Chunk' : 'Chunks'} • ${itemCount} ${itemCount === 1 ? 'Item' : 'Items'})`;
  }

  protected saveHint(): string {
    const missingChunks = this.selectedChunkCount() === 0;
    const missingItems = this.selectedFertilizerCount() + this.selectedGodownControls().length === 0;
    if (missingChunks && missingItems) {
      return 'Select at least one chunk and one inventory item to save.';
    }
    if (missingChunks) {
      return 'Select at least one chunk to save this entry.';
    }
    if (missingItems) {
      return 'Select at least one fertilizer or Godown item to save this entry.';
    }
    return '';
  }

  protected setFertilizerSearch(event: Event): void {
    const input = event.target;
    if (input instanceof HTMLInputElement) {
      this.fertilizerSearch.set(input.value);
    }
  }

  protected setGodownSearch(event: Event): void {
    const target = event.target;
    if (target instanceof HTMLInputElement) this.godownSearch.set(target.value);
  }

  protected onGodownItemChange(control: GodownEntryControl): void {
    if (!control.selected.value) control.quantity.reset(0);
    this.syncGodownQuantityDisabledState();
    this.formRevision.update((revision) => revision + 1);
  }

  protected godownStockPreview(control: GodownEntryControl): {
    totalQuantity: number;
    remainingAfter: number;
    exceeds: boolean;
  } | null {
    this.formRevision();
    if (!control.selected.value || this.selectedChunkCount() === 0) return null;
    const quantity = Number(control.quantity.value);
    if (!Number.isFinite(quantity) || quantity <= 0) return null;
    const totalQuantity = quantity * this.selectedChunkCount();
    return {
      totalQuantity,
      remainingAfter: Math.max(0, control.stock.availableQty - totalQuantity),
      exceeds: totalQuantity > control.stock.availableQty + 1e-8,
    };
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

  private async loadMasterData(farmId: string): Promise<void> {
    const requestId = ++this.masterRequestId;
    this.loading.set(true);
    this.errorMessage.set('');
    try {
      const [masterData, godownStock] = await Promise.all([
        this.entryService.getFarmMasterData(
          farmId,
          (fresh) => {
            if (requestId === this.masterRequestId) {
              this.applyMasterData(fresh);
            }
          },
        ),
        this.entryService.getGodownStockSummary(farmId),
      ]);
      if (requestId !== this.masterRequestId) {
        return;
      }
      this.applyMasterData(masterData);
      this.setGodownControls(godownStock);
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
        new FormControl(previousSelection[plot.id]?.value ?? false, { nonNullable: true }),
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

  private setGodownControls(stocks: GodownStock[]): void {
    const eligible = stocks.filter((stock) =>
      stock.category === 'FERTILIZER' ||
      stock.category === 'FERTILIZER_PESTICIDE' ||
      stock.category === 'FIELD_SUPPLY' ||
      stock.isReturnable === true,
    );
    const previous = new Map(this.godownControls().map((control) => [control.stock.itemId, control]));
    this.godownControls.set(eligible.map((stock) => {
      const previousControl = previous.get(stock.itemId);
      const selected = previousControl?.selected.value ?? false;
      return {
        stock,
        selected: new FormControl(selected, { nonNullable: true }),
        quantity: new FormControl<number | null>(
          { value: previousControl?.quantity.value ?? 0, disabled: !selected || this.busy() },
          {
            validators: [
              Validators.required,
              Validators.min(0.01),
              Validators.max(99999999.99),
              Validators.pattern(/^\d+(?:\.\d{1,2})?$/),
            ],
          },
        ),
      };
    }));
    this.syncGodownQuantityDisabledState();
    this.formRevision.update((revision) => revision + 1);
  }

  private syncGodownQuantityDisabledState(): void {
    for (const control of this.godownControls()) {
      const shouldBeDisabled = !control.selected.value || this.busy();
      if (shouldBeDisabled && control.quantity.enabled) control.quantity.disable({ emitEvent: false });
      if (!shouldBeDisabled && control.quantity.disabled) control.quantity.enable({ emitEvent: false });
    }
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