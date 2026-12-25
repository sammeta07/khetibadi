import { CommonModule } from '@angular/common';
import { Component, computed, DestroyRef, HostListener, inject, OnInit, signal } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { combineLatest, map } from 'rxjs';
import { FarmWorkspaceComponent } from '../shell/farm-workspace.component';
import { ReportComponent } from '../../reports/report/report.component';
import { ExportDispatchComponent } from '../../dashboard/export-dispatch/export-dispatch.component';
import { FarmAnalyticsComponent } from '../../dashboard/farm-analytics/farm-analytics.component';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { SkeletonLoaderComponent } from '../../../shared/components/skeleton-loader/skeleton-loader.component';
import { ConfirmDialogComponent } from '../../../shared/dialogs/confirm-dialog/confirm-dialog.component';
import { NormalizeTextDirective } from '../../../shared/directives/normalize-text.directive';
import { SmartTitleCasePipe } from '../../../shared/pipes/smart-title-case.pipe';
import type { ChunkAction, Plot } from '../../../shared/models/chunk.models';
import type { Fertilizer } from '../../../shared/models/fertilizer.models';
import type {
  ChunkActionEntry,
  ChunkPlantation,
  HarvestPlantationSummary,
} from '../shell/farm-workspace.service';
import type { GodownItem } from '../godown/godown.service';
import type {
  ExpectedYieldType,
  HarvestGrade,
  WorkspaceDropdown,
  WorkspaceDropdownPosition,
  WorkspaceTab,
} from './farm-workspace-tab.models';
import { FarmWorkspaceTabService } from './farm-workspace-tab.service';

@Component({
  selector: 'app-farm-workspace-tab',
  standalone: true,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    RouterLink,
    ReportComponent,
    ExportDispatchComponent,
    FarmAnalyticsComponent,
    EmptyStateComponent,
    SkeletonLoaderComponent,
    ConfirmDialogComponent,
    NormalizeTextDirective,
    SmartTitleCasePipe,
  ],
  templateUrl: './farm-workspace-tab.component.html',
  styleUrl: './farm-workspace-tab.component.scss',
})
export class FarmWorkspaceTabComponent implements OnInit {
  private readonly farmWorkspaceTabService = inject(FarmWorkspaceTabService);
  private readonly workspace = inject(FarmWorkspaceComponent);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  readonly activeTab = signal(this.route.snapshot.data['workspaceTab'] as WorkspaceTab);
  private readonly collapsedEntryChunks = signal<Set<string>>(new Set());
  readonly farmId = signal(
    this.farmWorkspaceTabService.farmIdFromRoute(
      this.route.snapshot.pathFromRoot.map((route) => route.paramMap.get('farmId')),
    ) ?? '',
  );
  readonly farm = this.workspace.farm;
  readonly insightsContext = this.workspace.insightsContext;
  readonly role = this.workspace.role;
  readonly chunks = this.workspace.chunks;
  readonly chunksWithEntryActionOrder = computed(() =>
    this.chunks().map((chunk) => {
      const actions = [...(chunk.actions ?? [])];
      const reportsIndex = actions.findIndex((action) => action.code === 'REPORTS');
      const usageIndex = actions.findIndex((action) => action.code === 'USAGE');
      if (reportsIndex !== -1 && usageIndex !== -1) {
        [actions[reportsIndex], actions[usageIndex]] = [actions[usageIndex], actions[reportsIndex]];
      }
      return { ...chunk, actions };
    }),
  );

  protected isEntryChunkExpanded(chunkId: string): boolean {
    return !this.collapsedEntryChunks().has(chunkId);
  }

  protected allEntryChunksExpanded(): boolean {
    const collapsed = this.collapsedEntryChunks();
    const chunks = this.chunks();
    return chunks.length > 0 && chunks.every((chunk) => !collapsed.has(chunk.id));
  }

  protected toggleAllEntryChunks(): void {
    this.collapsedEntryChunks.set(
      this.allEntryChunksExpanded()
        ? new Set(this.chunks().map((chunk) => chunk.id))
        : new Set(),
    );
  }

  protected toggleEntryChunk(chunkId: string): void {
    this.collapsedEntryChunks.update((collapsed) => {
      const next = new Set(collapsed);
      if (next.has(chunkId)) {
        next.delete(chunkId);
      } else {
        next.add(chunkId);
      }
      return next;
    });
  }

  readonly fertilizers = this.workspace.fertilizers;
  readonly members = this.workspace.members;
  readonly plantations = this.workspace.plantations;
  readonly loading = this.workspace.loading;
  readonly busy = this.workspace.busy;
  readonly fertilizerStatusChangingIds = this.workspace.fertilizerStatusChangingIds;
  readonly errorMessage = this.workspace.errorMessage;
  readonly chunkCodes = this.workspace.chunkCodes;
  readonly fertilizerName = this.workspace.fertilizerName;
  readonly fertilizerUnit = this.workspace.fertilizerUnit;
  readonly fertilizerInitialQuantity = this.workspace.fertilizerInitialQuantity;
  readonly fertilizerRestockEditorId = this.workspace.fertilizerRestockEditorId;
  readonly fertilizerRestockQuantity = this.workspace.fertilizerRestockQuantity;
  readonly fertilizerStockChangingIds = this.workspace.fertilizerStockChangingIds;
  readonly plantationChunkId = this.workspace.plantationChunkId;
  readonly editingPlantation = this.workspace.editingPlantation;
  readonly plantationOutputLock = this.workspace.plantationOutputLock;
  readonly plantationMaterials = this.workspace.plantationMaterials;
  readonly activeWorkspaceDropdown = signal<WorkspaceDropdown | null>(null);
  readonly workspaceDropdownPosition = signal<WorkspaceDropdownPosition | null>(null);
  readonly expectedYieldTypeOptions: Array<{ value: ExpectedYieldType; label: string }> = [
    { value: 'FRUIT', label: 'Fruit' },
    { value: 'GRAIN', label: 'Grain' },
    { value: 'FLOWER', label: 'Flower' },
    { value: 'VEGETABLE', label: 'Vegetable' },
    { value: 'TIMBER', label: 'Timber' },
    { value: 'OTHER', label: 'Other' },
  ];
  readonly expectedYieldUnitOptions = [
    { value: 'kg', label: 'kg' },
    { value: 'quintal', label: 'Quintal' },
    { value: 'ton', label: 'Ton' },
    { value: 'litre', label: 'Litre' },
    { value: 'pieces', label: 'Pieces' },
    { value: 'crates', label: 'Crates' },
    { value: 'box', label: 'Box' },
  ];
  readonly harvestGradeOptions: HarvestGrade[] = ['Grade A', 'Grade B', 'Grade C'];
  readonly plantationMaterialsLoading = this.workspace.plantationMaterialsLoading;
  readonly plantationMaterialsError = this.workspace.plantationMaterialsError;
  readonly plantationForm = this.workspace.plantationForm;
  readonly activeChunkAction = this.workspace.activeChunkAction;
  readonly editingChunkActionEntry = this.workspace.editingChunkActionEntry;
  readonly chunkActionForm = this.workspace.chunkActionForm;
  readonly chunkActionMaterials = this.workspace.chunkActionMaterials;
  readonly chunkActionMaterialsLoading = this.workspace.chunkActionMaterialsLoading;
  readonly chunkActionMaterialsError = this.workspace.chunkActionMaterialsError;
  readonly usageDialogChunk = this.workspace.usageDialogChunk;
  readonly usageItems = this.workspace.usageItems;
  readonly usageItemsLoading = this.workspace.usageItemsLoading;
  readonly usageItemsError = this.workspace.usageItemsError;
  readonly usageSaveError = this.workspace.usageSaveError;
  readonly usageSearch = this.workspace.usageSearch;
  readonly usageQuantities = this.workspace.usageQuantities;
  readonly usageSaving = this.workspace.usageSaving;
  readonly activeSupervisorCount = this.workspace.activeSupervisorCount;
  readonly totalPlants = this.workspace.totalPlants;
  readonly expectedYieldSummary = this.workspace.expectedYieldSummary;
  readonly selectedChunkCode = this.workspace.selectedChunkCode;
  harvestPlantationsFor = (chunkId: string, outputType?: ExpectedYieldType | ''): HarvestPlantationSummary[] =>
    this.workspace.harvestPlantationsFor(chunkId, outputType);
  harvestOutputTypesFor = (chunkId: string): ExpectedYieldType[] =>
    this.workspace.harvestOutputTypesFor(chunkId);

  protected plantationLabel(plantation: ChunkPlantation): string {
    return plantation.output_name;
  }
  readonly plantationToDelete = signal<ChunkPlantation | null>(null);
  readonly chunkActionEntryToDelete = signal<ChunkActionEntry | null>(null);
  readonly viewingPlantationsChunk = signal<Plot | null>(null);
  readonly viewingChunkAction = signal<{ chunk: Plot; action: ChunkAction } | null>(null);
  readonly viewingChunkReport = signal<Plot | null>(null);
  readonly viewingChunkInsights = signal<Plot | null>(null);

  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    if (this.activeWorkspaceDropdown() !== null) {
      this.closeWorkspaceDropdown();
      return;
    }
    if (this.plantationToDelete() || this.chunkActionEntryToDelete()) {
      return;
    }
    if (this.activeChunkAction()) {
      this.closeChunkActionForm();
      return;
    }
    if (this.plantationChunkId()) {
      this.closePlantationForm();
      return;
    }
    if (this.usageDialogChunk()) {
      this.closeUsageDialog();
      return;
    }
    if (this.viewingChunkAction()) {
      this.closeChunkActionDetails();
      return;
    }
    if (this.viewingPlantationsChunk()) {
      this.closePlantationDetails();
      return;
    }
    if (this.viewingChunkInsights()) {
      this.closeChunkInsights();
      return;
    }
    if (this.viewingChunkReport()) {
      this.closeChunkReport();
    }
  }

  ngOnInit(): void {
    this.route.data
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((data) => {
        const tab = data['workspaceTab'] as WorkspaceTab;
        this.activeTab.set(tab);
        if (tab === 'chunks' || tab === 'entry') {
          void this.workspace.loadWorkspace();
        } else if (tab === 'analytics') {
          void this.workspace.loadInsightsContext();
        }
      });
    combineLatest(this.route.pathFromRoot.map((route) => route.paramMap))
      .pipe(
        map((paramMaps) =>
          this.farmWorkspaceTabService.farmIdFromRoute(
            paramMaps.map((params) => params.get('farmId')),
          ),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((routeFarmId) => {
        if (!routeFarmId) {
          this.farmId.set('');
          void this.router.navigate(['/farms', 'my-farms'], { replaceUrl: true });
          return;
        }
        this.farmId.set(routeFarmId);
      });
  }

  navigateToDashboard = (): void => this.workspace.navigateToDashboard();
  plantationsFor = (chunkId: string): ChunkPlantation[] => this.workspace.plantationsFor(chunkId);
  inputValue = (event: Event): string => this.workspace.inputValue(event);
  formatPlantedDate = (value: string): string => this.workspace.formatPlantedDate(value);
  formatArea = (value: number | null | undefined): string => this.workspace.formatArea(value);
  formatMoney = (value: number): string => this.workspace.formatMoney(value);
  inputCostForChunk = (chunkId: string): number => this.workspace.inputCostForChunk(chunkId);
  addChunks = (event: SubmitEvent): Promise<void> => this.workspace.addChunks(event);
  chunkActionFor = (chunk: Plot, code: ChunkAction['code']): ChunkAction | null =>
    chunk.actions?.find((action) => action.code === code) ?? null;
  openFertilizersSpray = (chunk: Plot): void => {
    const action = this.chunkActionFor(chunk, 'FERTILIZER');
    if (action) {
      this.openChunkActionForm(chunk, { ...action, label: 'Fertilizers/Spray' });
    }
  };
  openHarvesting = (chunk: Plot): void => {
    const action = this.chunkActionFor(chunk, 'HARVESTING');
    if (action) {
      this.handleChunkAction(chunk, action);
    }
  };
  openUsageDialog = (chunk: Plot): void => this.workspace.openUsageDialog(chunk);
  closeUsageDialog = (): void => this.workspace.closeUsageDialog();
  visibleUsageItems = (): GodownItem[] => this.workspace.visibleUsageItems();
  isUsageItemSelected = (itemId: string): boolean => this.workspace.isUsageItemSelected(itemId);
  toggleUsageItem = (item: GodownItem, event: Event): void => this.workspace.toggleUsageItem(item, event);
  usageQuantityInputId = (itemId: string): string => this.workspace.usageQuantityInputId(itemId);
  setUsageSearch = (event: Event): void => this.workspace.usageSearch.set(this.inputValue(event));
  setUsageQuantity = (itemId: string, event: Event): void => this.workspace.setUsageQuantity(itemId, event);
  usageQuantityValid = (itemId: string): boolean => this.workspace.usageQuantityValid(itemId);
  usageSelectedCount = (): number => this.workspace.usageSelectedCount();
  usageCanSave = (): boolean => this.workspace.usageCanSave();
  saveUsageDialog = (): Promise<void> => this.workspace.saveUsageDialog();
  openPlantationForm = (chunkId: string, plantation?: ChunkPlantation): void => {
    this.closeWorkspaceDropdown();
    this.workspace.openPlantationForm(chunkId, plantation);
  };
  selectHarvestOutputType = (outputType: ExpectedYieldType): void => {
    this.closeWorkspaceDropdown();
    this.workspace.selectHarvestOutputType(outputType);
  };
  openPlantationDetails = (chunk: Plot): void => this.viewingPlantationsChunk.set(chunk);
  closePlantationDetails = (): void => this.viewingPlantationsChunk.set(null);
  openChunkActionDetails = (chunk: Plot, action: ChunkAction): void =>
    this.viewingChunkAction.set({ chunk, action });
  openFertilizerActionDetails = (chunk: Plot, action: ChunkAction): void =>
    this.viewingChunkAction.set({ chunk, action: { ...action, label: 'Fertilizers/Spray' } });
  closeChunkActionDetails = (): void => this.viewingChunkAction.set(null);
  openChunkReport = (chunk: Plot): void => this.viewingChunkReport.set(chunk);
  closeChunkReport = (): void => this.viewingChunkReport.set(null);
  openChunkInsights = (chunk: Plot): void => this.viewingChunkInsights.set(chunk);
  closeChunkInsights = (): void => this.viewingChunkInsights.set(null);
  chunkActionEntryTitle = (entry: ChunkActionEntry): string =>
    entry.cropName ?? entry.itemName ?? entry.actionLabel;
  chunkActionEntryMetric = (entry: ChunkActionEntry): string => {
    if (entry.quantity !== null) {
      return `${this.workspace.formatStockQuantity(entry.quantity)} ${entry.unit ?? ''}`.trim();
    }
    if (entry.waterQuantity !== null) {
      return `${this.workspace.formatStockQuantity(entry.waterQuantity)} ${entry.waterUnit ?? ''}`.trim();
    }
    if (entry.durationMinutes !== null) {
      return `${this.workspace.formatStockQuantity(entry.durationMinutes)} min`;
    }
    return 'Recorded';
  };
  chunkActionEntrySubtitle = (entry: ChunkActionEntry): string => {
    const details: string[] = [];
    if (entry.gradeName) details.push(entry.gradeName);
    if (entry.totalBoxes !== null) details.push(`${entry.totalBoxes} boxes`);
    if (entry.weightKg !== null) details.push(`${this.workspace.formatStockQuantity(entry.weightKg)} kg`);
    if (entry.waterQuantity !== null && entry.quantity !== null) {
      details.push(`Water ${this.workspace.formatStockQuantity(entry.waterQuantity)} ${entry.waterUnit ?? ''}`.trim());
    }
    if (entry.durationMinutes !== null && entry.quantity !== null) {
      details.push(`${this.workspace.formatStockQuantity(entry.durationMinutes)} min`);
    }
    if (entry.materialCost > 0) details.push(`Cost ${this.formatMoney(entry.materialCost)}`);
    if (entry.notes) details.push(entry.notes);
    return details.join(' · ') || entry.actionLabel;
  };
  openChunkActionEntryForEdit = (chunk: Plot, action: ChunkAction, entry: ChunkActionEntry): void => {
    this.openChunkActionForm(chunk, action, entry);
  };
  requestChunkActionEntryDelete = (entry: ChunkActionEntry): void =>
    this.chunkActionEntryToDelete.set(entry);
  cancelChunkActionEntryDelete = (): void => this.chunkActionEntryToDelete.set(null);
  confirmChunkActionEntryDelete = (entry: ChunkActionEntry): void => {
    if (this.busy()) {
      return;
    }
    this.chunkActionEntryToDelete.set(null);
    void this.workspace.deleteChunkActionEntry(entry);
  };
  handleChunkAction = (chunk: Plot, action: ChunkAction): void =>
    this.workspace.handleChunkAction(chunk, action);
  actionUsesInventory = (): boolean => this.workspace.actionUsesInventory();
  actionRequiresInventory = (): boolean => this.workspace.actionRequiresInventory();
  actionNeedsHarvestDetails = (): boolean => this.workspace.actionNeedsHarvestDetails();
  requiredHarvestDetailsInvalid = (): boolean => this.workspace.requiredHarvestDetailsInvalid();
  hasAvailableChunkActionMaterials = (): boolean =>
    this.workspace.hasAvailableChunkActionMaterials();
  chunkActionMaterialHasStock = (item: GodownItem): boolean =>
    this.workspace.chunkActionMaterialHasStock(item);
  chunkActionMaterialLabel = (item: GodownItem): string =>
    this.workspace.chunkActionMaterialLabel(item);
  availableChunkActionMaterialQuantity = (): number | null =>
    this.workspace.availableChunkActionMaterialQuantity();
  selectedChunkActionMaterial = (): GodownItem | null =>
    this.workspace.selectedChunkActionMaterial();
  requiredChunkActionQuantityInvalid = (): boolean =>
    this.workspace.requiredChunkActionQuantityInvalid();
  chunkActionQuantityExceedsStock = (): boolean =>
    this.workspace.chunkActionQuantityExceedsStock();
  chunkActionEntriesFor = (chunkId: string, actionCode: ChunkAction['code']) =>
    this.workspace.chunkActionEntriesFor(chunkId, actionCode);
  chunkFertilizerEntriesFor = (chunkId: string): ChunkActionEntry[] =>
    [
      ...this.workspace.chunkActionEntriesFor(chunkId, 'FERTILIZER'),
      ...this.workspace.chunkActionEntriesFor(chunkId, 'SPRAY'),
    ].sort((left, right) =>
      right.entryDate.localeCompare(left.entryDate) ||
      right.createdAt.localeCompare(left.createdAt),
    );
  latestChunkActionEntry = (chunkId: string) => this.workspace.latestChunkActionEntry(chunkId);
  chunkActionEntrySummary = (entry: Parameters<FarmWorkspaceComponent['chunkActionEntrySummary']>[0]): string =>
    this.workspace.chunkActionEntrySummary(entry);
  openChunkActionForm = (chunk: Plot, action: ChunkAction, entry?: ChunkActionEntry): void => {
    this.closeWorkspaceDropdown();
    this.workspace.openChunkActionForm(chunk, action, entry);
  };
  closeChunkActionForm = (): void => {
    this.closeWorkspaceDropdown();
    this.workspace.closeChunkActionForm();
  };
  saveChunkAction = (): Promise<void> => this.workspace.saveChunkAction();
  requestPlantationDelete = (plantation: ChunkPlantation): void => this.plantationToDelete.set(plantation);
  cancelPlantationDelete = (): void => this.plantationToDelete.set(null);
  confirmPlantationDelete = (plantation: ChunkPlantation): void => {
    if (this.busy()) {
      return;
    }
    this.plantationToDelete.set(null);
    void this.workspace.deletePlantation(plantation);
  };
  closePlantationForm = (): void => {
    this.closeWorkspaceDropdown();
    this.workspace.closePlantationForm();
  };
  savePlantation = (): Promise<void> => this.workspace.savePlantation();
  addFertilizer = (event: SubmitEvent): Promise<void> => this.workspace.addFertilizer(event);
  openFertilizerRestock = (fertilizer: Fertilizer): void => this.workspace.openFertilizerRestock(fertilizer);
  cancelFertilizerRestock = (): void => this.workspace.cancelFertilizerRestock();
  addFertilizerStock = (fertilizer: Fertilizer, event: SubmitEvent): Promise<void> =>
    this.workspace.addFertilizerStock(fertilizer, event);
  formatStockQuantity = (value: number): string => this.workspace.formatStockQuantity(value);
  plantingMaterialLabel = (item: GodownItem & { availableQty: number }): string =>
    this.workspace.plantingMaterialLabel(item);
  selectedPlantingMaterialLabel = (): string => {
    const itemId = this.plantationForm.controls.materialItemId.value;
    const item = this.plantationMaterials().find((material) => material.id === itemId);
    return item ? this.plantingMaterialLabel(item) : 'Select available Godown stock';
  };
  selectedExpectedYieldTypeLabel = (): string =>
    this.expectedYieldTypeOptions.find(
      (option) => option.value === this.plantationForm.controls.expectedYieldType.value,
    )?.label ?? this.plantationForm.controls.expectedYieldType.value;
  selectedExpectedYieldUnitLabel = (): string =>
    this.expectedYieldUnitOptions.find(
      (option) => option.value === this.plantationForm.controls.expectedYieldUnit.value,
    )?.label ?? this.plantationForm.controls.expectedYieldUnit.value;
  selectedChunkActionMaterialLabel = (): string => {
    const itemId = this.chunkActionForm.controls.itemId.value;
    if (!itemId) {
      return 'Choose an item';
    }
    const item = this.chunkActionMaterials().find((material) => material.id === itemId);
    return item ? this.chunkActionMaterialLabel(item) : 'Choose an item';
  };
  selectedHarvestPlantationLabel = (): string => {
    const plantationId = this.chunkActionForm.controls.plantationId.value;
    const outputType = this.chunkActionForm.controls.outputType.value;
    const plantations = this.harvestPlantationsFor(
      this.activeChunkAction()?.chunk.id ?? '',
      outputType,
    );
    return plantations.find((plantation) => plantation.plantationId === plantationId)?.outputName ??
      'Select output name';
  };
  selectedHarvestOutputTypeLabel = (): string =>
    this.expectedYieldTypeOptions.find(
      (option) => option.value === this.chunkActionForm.controls.outputType.value,
    )?.label ?? 'Select output type';
  harvestOutputTypeLabel = (value: ExpectedYieldType): string =>
    this.expectedYieldTypeOptions.find((option) => option.value === value)?.label ?? value;
  selectedHarvestPlantation = (): HarvestPlantationSummary | null =>
    this.workspace.selectedHarvestPlantation();
  harvestUnitLabel = (unit: string): string =>
    this.expectedYieldUnitOptions.find((option) => option.value === unit)?.label ?? unit;
  toggleWorkspaceDropdown = (dropdown: WorkspaceDropdown, event: Event): void => {
    if (this.activeWorkspaceDropdown() === dropdown) {
      this.closeWorkspaceDropdown();
      return;
    }

    const trigger = event.currentTarget as HTMLElement;
    const rect = trigger.getBoundingClientRect();
    const viewportPadding = 12;
    const optionCount = dropdown === 'plantingMaterial'
      ? this.plantationMaterials().length
      : dropdown === 'yieldType'
        ? this.expectedYieldTypeOptions.length
        : dropdown === 'yieldUnit'
          ? this.expectedYieldUnitOptions.length
          : dropdown === 'harvestOutputType'
              ? this.harvestOutputTypesFor(this.activeChunkAction()?.chunk.id ?? '').length
              : dropdown === 'harvestPlantation'
                ? this.harvestPlantationsFor(
                  this.activeChunkAction()?.chunk.id ?? '',
                  this.chunkActionForm.controls.outputType.value,
                ).length
                : this.chunkActionMaterials().length + 1;
    const desiredHeight = Math.min(optionCount * 56 + 8, window.innerHeight * 0.55, 360);
    const spaceBelow = window.innerHeight - rect.bottom - viewportPadding;
    const spaceAbove = rect.top - viewportPadding;
    const opensAbove = spaceBelow < Math.min(desiredHeight, 180) && spaceAbove > spaceBelow;
    const availableHeight = Math.max(96, Math.min(desiredHeight, opensAbove ? spaceAbove : spaceBelow));
    const width = Math.min(Math.max(rect.width, 200), window.innerWidth - viewportPadding * 2);
    const left = Math.min(
      Math.max(viewportPadding, rect.left + (rect.width - width) / 2),
      window.innerWidth - width - viewportPadding,
    );
    const top = opensAbove
      ? Math.max(viewportPadding, rect.top - availableHeight - 4)
      : Math.min(rect.bottom + 4, window.innerHeight - availableHeight - viewportPadding);

    this.workspaceDropdownPosition.set({ top, left, width, maxHeight: availableHeight });
    this.activeWorkspaceDropdown.set(dropdown);
  };
  closeWorkspaceDropdown = (): void => {
    this.activeWorkspaceDropdown.set(null);
    this.workspaceDropdownPosition.set(null);
  };
  selectPlantingMaterial = (itemId: string): void => {
    this.workspace.selectPlantingMaterial(itemId);
    this.closeWorkspaceDropdown();
  };
  updatePlantationOutputLockForName = (): void =>
    this.workspace.updatePlantationOutputLockForName();
  selectChunkActionMaterial = (itemId: string): void => {
    const control = this.chunkActionForm.controls.itemId;
    control.setValue(itemId);
    control.markAsDirty();
    control.markAsTouched();
    this.closeWorkspaceDropdown();
  };
  selectExpectedYieldType = (value: ExpectedYieldType): void => {
    if (this.plantationOutputLock()) return;
    const control = this.plantationForm.controls.expectedYieldType;
    control.setValue(value);
    control.markAsDirty();
    control.markAsTouched();
    this.closeWorkspaceDropdown();
  };
  selectExpectedYieldUnit = (value: string): void => {
    if (this.plantationOutputLock()) return;
    const control = this.plantationForm.controls.expectedYieldUnit;
    control.setValue(value);
    control.markAsDirty();
    control.markAsTouched();
    this.closeWorkspaceDropdown();
  };
  selectHarvestPlantation = (plantationId: string): void => {
    this.closeWorkspaceDropdown();
    this.workspace.selectHarvestPlantation(plantationId);
  };
  selectHarvestGrade = (grade: HarvestGrade): void => {
    this.workspace.selectHarvestGrade(grade);
  };
  availablePlantingMaterialQuantity = (): number | null =>
    this.workspace.availablePlantingMaterialQuantity();
  plantingMaterialQuantityExceedsStock = (): boolean =>
    this.workspace.plantingMaterialQuantityExceedsStock();
  setFertilizerActive = (fertilizer: Fertilizer, isActive: boolean): Promise<void> =>
    this.workspace.setFertilizerActive(fertilizer, isActive);
  setFertilizerActiveFromCheckbox = (fertilizer: Fertilizer, event: Event): Promise<void> =>
    this.setFertilizerActive(fertilizer, (event.target as HTMLInputElement).checked);
}