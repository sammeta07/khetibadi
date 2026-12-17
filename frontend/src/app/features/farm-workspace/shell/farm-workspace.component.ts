import { Component, computed, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { FormControl, FormGroup, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AuthStateService } from '../../../core/auth/auth-state.service';
import { NotificationService } from '../../../core/notifications/notification.service';
import {
  ChunkAction,
  ChunkActionCode,
  FarmActionUsageCount,
  Plot,
} from '../../../shared/models/chunk.models';
import { Fertilizer } from '../../../shared/models/fertilizer.models';
import { formatDateForDisplay, getTodayDate } from '../../../shared/utils/local-date.util';
import { SmartTitleCasePipe } from '../../../shared/pipes/smart-title-case.pipe';
import { normalizeFarmId } from '../../../shared/utils/farm-id.util';
import {
  GodownItem,
  GodownService,
} from '../godown/godown.service';
import { ChunkActionsService } from '../chunk-actions.service';
import type { ExpectedYieldType, WorkspaceRole } from './farm-workspace.models';
import { FarmWorkspaceService, parseChunkCodeInput } from './farm-workspace.service';
import type {
  ChunkActionEntry,
  ChunkPlantation,
  HarvestPlantationSummary,
  PlantationInput,
  SaveChunkActionEntryInput,
} from './farm-workspace.service';

const FARM_SECTIONS = new Set(['chunks', 'godown', 'workers', 'reports', 'insights']);
const ACTIONS_WITH_INVENTORY = new Set<ChunkActionCode>([
  'SETUP',
  'IRRIGATION',
  'FERTILIZER',
  'SPRAY',
  'PRUNING',
  'COVERING',
  'PACKING',
  'CLEARING',
]);
const ACTIONS_REQUIRING_INVENTORY = new Set<ChunkActionCode>([
  'SETUP',
  'IRRIGATION',
  'FERTILIZER',
  'SPRAY',
  'PRUNING',
  'COVERING',
  'PACKING',
]);
const HARVEST_GRADES = new Set(['Grade A', 'Grade B', 'Grade C']);
const INVENTORY_CATEGORIES_BY_ACTION: Partial<Record<ChunkActionCode, readonly string[]>> = {
  SETUP: ['SETUP', 'FIELD_SUPPLY', 'OTHER'],
  IRRIGATION: ['IRRIGATION'],
  FERTILIZER: ['FERTILIZER', 'FERTILIZER_PESTICIDE', 'OTHER'],
  SPRAY: ['SPRAY', 'FERTILIZER_PESTICIDE', 'OTHER'],
  PRUNING: ['PRUNING', 'FIELD_SUPPLY', 'OTHER'],
  COVERING: ['COVERING', 'FIELD_SUPPLY', 'OTHER'],
  PACKING: ['PACKING', 'PACKAGING', 'OTHER'],
  CLEARING: ['CLEARING', 'FIELD_SUPPLY', 'OTHER'],
};

@Component({
  selector: 'app-farm-workspace',
  standalone: true,
  imports: [
    RouterLink,
    RouterLinkActive,
    RouterOutlet,
    SmartTitleCasePipe,
  ],
  templateUrl: './farm-workspace.component.html',
  styleUrl: './farm-workspace.component.scss',
})
export class FarmWorkspaceComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly authState = inject(AuthStateService);
  private readonly notifications = inject(NotificationService);
  private readonly workspaceService = inject(FarmWorkspaceService);
  private readonly godownService = inject(GodownService);
  private readonly chunkActionsService = inject(ChunkActionsService);

  public readonly farm = signal<Awaited<ReturnType<FarmWorkspaceService['getMasterData']>>['farm'] | null>(null);
  public readonly switchableFarms = this.authState.farms;
  public readonly farmSwitcherOpen = signal(false);
  public readonly role = signal<WorkspaceRole | null>(null);
  public readonly chunks = signal<Awaited<ReturnType<FarmWorkspaceService['getMasterData']>>['chunks']>([]);
  public readonly fertilizers = signal<Awaited<ReturnType<FarmWorkspaceService['getMasterData']>>['fertilizers']>([]);
  public readonly members = signal<Awaited<ReturnType<FarmWorkspaceService['getMasterData']>>['members']>([]);
  public readonly farmChunkActions = signal<ChunkAction[]>([]);
  public readonly farmActionUsageCounts = signal<FarmActionUsageCount[]>([]);
  public readonly selectedFarmActionCodes = signal<ChunkActionCode[]>([]);
  public readonly chunkActionSettingsOpen = signal(false);
  public readonly chunkActionSettingsLoading = signal(false);
  public readonly syncingFarmActions = signal(false);
  public readonly plantations = signal<ChunkPlantation[]>([]);
  public readonly chunkActionEntries = signal<ChunkActionEntry[]>([]);
  public readonly chunkInputCosts = signal<Array<{ chunkId: string; totalCost: number }>>([]);
  public readonly loading = signal(true);
  public readonly busy = signal(false);
  public readonly chunkStatusChangingIds = signal<ReadonlySet<string>>(new Set());
  public readonly fertilizerStatusChangingIds = signal<ReadonlySet<string>>(new Set());
  public readonly errorMessage = signal('');
  public readonly chunkCodes = signal('');
  public readonly fertilizerName = signal('');
  public readonly fertilizerUnit = signal('kg');
  public readonly fertilizerInitialQuantity = signal('0');
  public readonly fertilizerRestockEditorId = signal<string | null>(null);
  public readonly fertilizerRestockQuantity = signal('');
  public readonly fertilizerStockChangingIds = signal<ReadonlySet<string>>(new Set());
  public readonly plantationChunkId = signal('');
  public readonly plantationOutputLock = signal<Pick<ChunkPlantation, 'expected_yield_type' | 'expected_yield_unit'> | null>(null);
  public readonly plantationMaterials = signal<Array<GodownItem & { availableQty: number }>>([]);
  public readonly plantationMaterialsLoading = signal(false);
  public readonly plantationMaterialsError = signal('');
  public readonly activeChunkAction = signal<{ chunk: Plot; action: ChunkAction } | null>(null);
  public readonly editingChunkActionEntry = signal<ChunkActionEntry | null>(null);
  public readonly chunkActionMaterials = signal<GodownItem[]>([]);
  public readonly chunkActionMaterialsLoading = signal(false);
  public readonly chunkActionMaterialsError = signal('');
  public readonly editingPlantation = signal<ChunkPlantation | null>(null);
  public readonly activeChunks = computed(() =>
    this.chunks().filter((chunk) => chunk.is_active && !chunk.isDisabled),
  );
  public readonly harvestableChunks = computed(() =>
    this.activeChunks().filter((chunk) =>
      chunk.actions?.some((action) => action.code === 'HARVESTING'),
    ),
  );
  public readonly activeSupervisorCount = computed(() =>
    this.members().filter((member) => member.role === 'SUPERVISOR' && member.is_active).length,
  );
  public readonly totalPlants = computed(() =>
    this.plantations().reduce((total, plantation) => total + plantation.plant_count, 0),
  );
  public readonly expectedYieldSummary = computed(() => {
    const totals = new Map<string, number>();
    for (const plantation of this.plantations()) {
      const key = plantation.expected_yield_unit;
      totals.set(key, (totals.get(key) ?? 0) + plantation.expected_yield_qty);
    }
    if (totals.size === 0) {
      return 'Not set';
    }
    return [...totals].map(([unit, amount]) => `${new Intl.NumberFormat().format(amount)} ${unit}`).join(' · ');
  });
  public readonly selectedChunkCode = computed(() =>
    this.chunks().find((chunk) => chunk.id === this.plantationChunkId())?.plot_code ?? '',
  );

  public readonly plantationForm = new FormGroup({
    expectedYieldType: new FormControl<ExpectedYieldType>('FRUIT', { nonNullable: true, validators: [Validators.required] }),
    outputName: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.maxLength(150)] }),
    expectedYieldQty: new FormControl<number | null>(null, { validators: [Validators.required, Validators.min(0)] }),
    expectedYieldUnit: new FormControl('kg', { nonNullable: true, validators: [Validators.required, Validators.maxLength(20)] }),
    materialItemId: new FormControl('', { nonNullable: true }),
    materialQuantity: new FormControl<number | null>(null),
  });
  public readonly chunkActionForm = new FormGroup({
    itemId: new FormControl('', { nonNullable: true }),
    quantity: new FormControl<number | null>(null),
    outputType: new FormControl<ExpectedYieldType | ''>('', { nonNullable: true }),
    plantationId: new FormControl('', { nonNullable: true }),
    gradeName: new FormControl('Grade A', { nonNullable: true }),
    entryDate: new FormControl(getTodayDate(), { nonNullable: true, validators: [Validators.required] }),
    notes: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(2000)] }),
  });

  private farmId = '';
  private workspaceRequestId = 0;
  private workspaceDataLoadedFarmId = '';
  private workspaceLoadPromise?: Promise<void>;
  private chunkActionMaterialsRequestId = 0;
  private chunkActionsLoadedFarmId = '';
  private chunkActionsRequest?: Promise<boolean>;
  private insightsContextLoadedFarmId = '';
  private insightsContextRequestId = 0;
  private insightsContextPromise?: Promise<void>;

  async ngOnInit(): Promise<void> {
    this.route.paramMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((params) => {
        const farmId = normalizeFarmId(params.get('farmId'));
        if (!farmId) {
          this.redirectInvalidFarmId();
          return;
        }
        const farmChanged = this.farmId !== farmId;
        this.farmId = farmId;
        this.authState.setActiveFarmId(this.farmId);
        if (farmChanged) {
          this.workspaceRequestId += 1;
          this.workspaceDataLoadedFarmId = '';
          this.workspaceLoadPromise = undefined;
          this.chunkActionsLoadedFarmId = '';
          this.chunkActionsRequest = undefined;
          this.insightsContextLoadedFarmId = '';
          this.insightsContextRequestId += 1;
          this.insightsContextPromise = undefined;
          this.farm.set(null);
          this.role.set(null);
          this.plantations.set([]);
          this.chunkActionEntries.set([]);
          this.activeChunkAction.set(null);
          this.editingChunkActionEntry.set(null);
          this.chunkInputCosts.set([]);
          this.farmChunkActions.set([]);
          this.farmActionUsageCounts.set([]);
          this.selectedFarmActionCodes.set([]);
          this.chunkActionSettingsOpen.set(false);
          this.chunkActionSettingsLoading.set(false);
          this.syncingFarmActions.set(false);
          this.busy.set(false);
          this.chunkStatusChangingIds.set(new Set());
          this.fertilizerStatusChangingIds.set(new Set());
        }
        this.loadFarmShell(farmId);
        if (this.shouldLoadWorkspaceData()) {
          void this.loadWorkspace();
        } else if (this.isInsightsRoute()) {
          void this.loadInsightsContext();
        }
      });
  }

  public toggleFarmSwitcher(): void {
    this.farmSwitcherOpen.update((isOpen) => !isOpen);
  }

  public closeFarmSwitcher(): void {
    this.farmSwitcherOpen.set(false);
  }

  public switchFarm(farmId: string): void {
    const selectedFarmId = normalizeFarmId(farmId);
    this.closeFarmSwitcher();
    if (!selectedFarmId || selectedFarmId === this.farmId) {
      return;
    }

    const segments = this.router.url.split(/[?#]/, 1)[0].split('/').filter(Boolean);
    const currentSection = this.currentFarmSection(segments);
    const legacySection = segments[3] ?? '';
    const destination = [FARM_SECTIONS.has(currentSection) ? currentSection : 'chunks'];
    if (currentSection === 'workspace') {
      if (legacySection === 'stock-in') {
        destination.push('stock-in');
      } else if (legacySection === 'exports') {
        destination.push('dispatch');
      }
    } else if (
      currentSection === 'chunks' &&
      (legacySection === 'stock-in' || legacySection === 'dispatch')
    ) {
      destination.push(legacySection);
    }
    void this.router.navigate(['/farms', selectedFarmId, ...destination]);
  }

  public isChunksSectionActive(): boolean {
    const segments = this.router.url.split(/[?#]/, 1)[0].split('/').filter(Boolean);
    return segments[2] === 'chunks' || segments[2] === 'workspace';
  }

  public isChunkSubTabActive(tab: 'entry' | 'stock-in' | 'dispatch'): boolean {
    const segments = this.router.url.split(/[?#]/, 1)[0].split('/').filter(Boolean);
    let currentTab: 'entry' | 'stock-in' | 'dispatch' = 'entry';
    if (segments[2] === 'chunks' && segments[3] === 'entry') {
      currentTab = 'entry';
    } else if (segments[2] === 'workspace' && segments[3] === 'stock-in') {
      currentTab = 'stock-in';
    } else if (
      (segments[2] === 'workspace' && segments[3] === 'exports') ||
      (segments[2] === 'chunks' && segments[3] === 'dispatch')
    ) {
      currentTab = 'dispatch';
    } else if (
      (segments[2] === 'chunks' && segments[3] === 'stock-in')
    ) {
      currentTab = 'stock-in';
    }
    return currentTab === tab;
  }

  public navigateToDashboard(): void {
    void this.router.navigate(['/farms', 'my-farms']);
  }

  public plantationsFor(chunkId: string): ChunkPlantation[] {
    return this.plantations().filter((plantation) => plantation.chunk_id === chunkId);
  }

  public harvestPlantationsFor(
    chunkId: string,
    outputType?: ExpectedYieldType | '',
  ): HarvestPlantationSummary[] {
    const summaries = new Map<string, HarvestPlantationSummary>();
    for (const plantation of this.plantationsFor(chunkId)) {
      if (plantation.plant_count <= 0 ||
        (outputType && plantation.expected_yield_type !== outputType)) {
        continue;
      }
      const outputName = plantation.output_name.trim();
      const key = outputName.toLowerCase();
      const summary = summaries.get(key);
      if (summary) {
        summary.expectedQuantity += plantation.expected_yield_qty;
      } else {
        summaries.set(key, {
          plantationId: plantation.id,
          outputName,
          outputType: plantation.expected_yield_type,
          expectedQuantity: plantation.expected_yield_qty,
          unit: plantation.expected_yield_unit,
        });
      }
    }
    return [...summaries.values()];
  }

  public harvestOutputTypesFor(chunkId: string): ExpectedYieldType[] {
    return [...new Set(this.harvestPlantationsFor(chunkId).map((plantation) => plantation.outputType))];
  }

  public inputCostForChunk(chunkId: string): number {
    return this.chunkInputCosts().find((item) => item.chunkId === chunkId)?.totalCost ?? 0;
  }

  public formatArea(area: number | null | undefined): string {
    return area == null ? 'Area not set' : new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(area);
  }

  public formatMoney(value: number): string {
    return `₹${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(value)}`;
  }

  public inputValue(event: Event): string {
    return (event.target as HTMLInputElement | HTMLSelectElement).value;
  }

  public formatPlantedDate(value: string): string {
    return formatDateForDisplay(value) ?? 'Select date';
  }

  public async addChunks(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    this.clearMessages();
    const chunkCodes = this.parseChunkCodes(this.chunkCodes());
    if (!chunkCodes) {
      return;
    }
    this.busy.set(true);
    let requestedFarmId = this.farmId;
    try {
      const farmId = this.requireValidFarmId();
      requestedFarmId = farmId;
      await this.workspaceService.addChunks(
        farmId,
        chunkCodes,
        this.selectedFarmActionCodes(),
      );
      if (farmId !== this.farmId) {
        return;
      }
      this.chunkCodes.set('');
      const freshMaster = await this.workspaceService.getMasterData(farmId);
      if (farmId !== this.farmId) {
        return;
      }
      this.applyMasterData(freshMaster);
      this.notifications.success(`${chunkCodes.length} chunk${chunkCodes.length === 1 ? '' : 's'} added.`);
    } catch (error) {
      if (!requestedFarmId || requestedFarmId === this.farmId) {
        this.errorMessage.set(error instanceof Error ? error.message : 'Could not add chunks.');
      }
    } finally {
      if (!requestedFarmId || requestedFarmId === this.farmId) {
        this.busy.set(false);
      }
    }
  }

  public async deleteChunkActionEntry(entry: ChunkActionEntry): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      const deleted = await this.workspaceService.deleteChunkActionEntry(entry.farmId, entry.id);
      if (!deleted) throw new Error('Could not delete this action entry.');
      this.chunkActionEntries.update((entries) => entries.filter((current) => current.id !== entry.id));
      if (entry.materialCost > 0) {
        this.applyGodownInputCost([{
          chunkId: entry.chunkId,
          totalCost: -entry.materialCost,
        }]);
      }
      this.notifications.success(`${entry.actionLabel} entry deleted.`);
    } catch (error) {
      this.notifications.error(error instanceof Error ? error.message : 'Could not delete this action entry.');
    } finally {
      this.busy.set(false);
    }
  }

  public async toggleChunkActionSettings(): Promise<void> {
    if (this.chunkActionSettingsOpen()) {
      this.chunkActionSettingsOpen.set(false);
      return;
    }
    this.chunkActionSettingsOpen.set(true);
    await this.ensureChunkActionsLoaded();
  }

  public isFarmChunkActionLocked(code: ChunkActionCode): boolean {
    return this.farmActionUsageCounts().some(
      (usage) => usage.code === code && usage.recordedEntryCount > 0,
    );
  }

  public allFarmChunkActionsSelected(): boolean {
    const actions = this.farmChunkActions();
    const selected = new Set(this.selectedFarmActionCodes());
    return actions.length > 0 && actions.every((action) => selected.has(action.code));
  }

  public someFarmChunkActionsSelected(): boolean {
    const selectedCount = this.selectedFarmActionCodes().length;
    return selectedCount > 0 && !this.allFarmChunkActionsSelected();
  }

  public allFarmChunkActionsLocked(): boolean {
    const actions = this.farmChunkActions();
    return actions.length > 0 && actions.every((action) => this.isFarmChunkActionLocked(action.code));
  }

  public async setFarmChunkAction(code: ChunkActionCode, selected: boolean): Promise<void> {
    if (this.syncingFarmActions() || (this.isFarmChunkActionLocked(code) && !selected)) {
      return;
    }
    const codes = new Set(this.selectedFarmActionCodes());
    if (selected) {
      codes.add(code);
    } else {
      codes.delete(code);
    }
    await this.syncFarmChunkActions([...codes]);
  }

  public async setAllFarmChunkActions(selected: boolean): Promise<void> {
    if (this.syncingFarmActions()) {
      return;
    }
    const lockedCodes = this.selectedFarmActionCodes().filter((code) =>
      this.isFarmChunkActionLocked(code),
    );
    const codes = selected
      ? this.farmChunkActions().map((action) => action.code)
      : lockedCodes;
    await this.syncFarmChunkActions(codes);
  }

  public handleChunkAction(chunk: Plot, action: ChunkAction): void {
    if (action.code === 'PLANTATION') {
      this.openPlantationForm(chunk.id);
      return;
    }
    this.openChunkActionForm(chunk, action);
  }

  public actionUsesInventory(): boolean {
    const code = this.activeChunkAction()?.action.code;
    return code !== undefined && ACTIONS_WITH_INVENTORY.has(code);
  }

  public actionRequiresInventory(): boolean {
    const code = this.activeChunkAction()?.action.code;
    return code !== undefined && ACTIONS_REQUIRING_INVENTORY.has(code);
  }

  public actionNeedsHarvestDetails(): boolean {
    return this.activeChunkAction()?.action.code === 'HARVESTING';
  }

  public requiredHarvestDetailsInvalid(): boolean {
    if (!this.actionNeedsHarvestDetails()) return false;
    const { outputType, plantationId, gradeName, quantity } = this.chunkActionForm.controls;
    return outputType.invalid || plantationId.invalid || gradeName.invalid || quantity.invalid ||
      !this.selectedHarvestPlantation();
  }

  public selectedHarvestPlantation(): HarvestPlantationSummary | null {
    const context = this.activeChunkAction();
    const { outputType, plantationId } = this.chunkActionForm.controls;
    if (!context || context.action.code !== 'HARVESTING' || !outputType.value || !plantationId.value) {
      return null;
    }
    return this.harvestPlantationsFor(context.chunk.id, outputType.value)
      .find((plantation) => plantation.plantationId === plantationId.value) ?? null;
  }

  public selectedChunkActionMaterial(): GodownItem | null {
    const itemId = this.chunkActionForm.controls.itemId.value;
    return this.chunkActionMaterials().find((item) => item.id === itemId) ?? null;
  }

  public availableChunkActionMaterialQuantity(): number | null {
    const material = this.selectedChunkActionMaterial();
    return material ? this.effectiveChunkActionMaterialQuantity(material) : null;
  }

  public requiredChunkActionQuantityInvalid(): boolean {
    if (!this.actionRequiresInventory()) return false;
    return this.chunkActionForm.controls.quantity.invalid ||
      this.chunkActionQuantityExceedsStock();
  }

  public chunkActionQuantityExceedsStock(): boolean {
    const quantity = this.chunkActionForm.controls.quantity.value;
    const availableQuantity = this.availableChunkActionMaterialQuantity();
    return quantity !== null &&
      availableQuantity !== null &&
      quantity > availableQuantity;
  }

  public hasAvailableChunkActionMaterials(): boolean {
    return this.chunkActionMaterials().some((item) =>
      this.chunkActionMaterialHasStock(item),
    );
  }

  public chunkActionMaterialHasStock(item: GodownItem): boolean {
    return this.effectiveChunkActionMaterialQuantity(item) > 0;
  }

  public chunkActionMaterialLabel(item: GodownItem): string {
    const name = item.variety ? `${item.name} (${item.variety})` : item.name;
    return `${name} · ${this.effectiveChunkActionMaterialQuantity(item)} ${item.unit} available`;
  }

  private effectiveChunkActionMaterialQuantity(item: GodownItem): number {
    const available = Number(item.availableQuantity ?? 0);
    const editingEntry = this.editingChunkActionEntry();
    return available + (
      editingEntry?.itemId === item.id
        ? Number(editingEntry.quantity ?? 0)
        : 0
    );
  }

  public latestChunkActionEntry(chunkId: string): ChunkActionEntry | null {
    return this.chunkActionEntries().find((entry) => entry.chunkId === chunkId) ?? null;
  }

  public chunkActionEntriesFor(chunkId: string, actionCode: ChunkAction['code']): ChunkActionEntry[] {
    return this.chunkActionEntries()
      .filter((entry) => entry.chunkId === chunkId && entry.actionCode === actionCode)
      .sort((a, b) =>
        b.entryDate.localeCompare(a.entryDate) ||
        b.createdAt.localeCompare(a.createdAt),
      );
  }

  public chunkActionEntrySummary(entry: ChunkActionEntry): string {
    if (entry.actionCode === 'HARVESTING') {
      return `${entry.cropName} · ${entry.quantity} ${entry.unit}`;
    }
    if (entry.itemName && entry.quantity !== null) {
      return `${entry.itemName} · ${this.formatStockQuantity(entry.quantity)} ${entry.unit ?? ''}`.trim();
    }
    if (entry.actionCode === 'IRRIGATION') {
      const water = entry.waterQuantity === null
        ? ''
        : `${this.formatStockQuantity(entry.waterQuantity)} ${entry.waterUnit ?? ''}`;
      const duration = entry.durationMinutes === null
        ? ''
        : `${this.formatStockQuantity(entry.durationMinutes)} min`;
      return [water, duration].filter(Boolean).join(' · ');
    }
    return entry.notes ?? 'Recorded';
  }

  public openChunkActionForm(
    chunk: Plot,
    action: ChunkAction,
    entry?: ChunkActionEntry,
  ): void {
    if (chunk.isDisabled || action.code === 'PLANTATION' || !this.canEdit()) {
      return;
    }
    this.clearMessages();
    this.editingChunkActionEntry.set(entry ?? null);
    this.activeChunkAction.set({ chunk, action });
    this.chunkActionMaterials.set([]);
    this.chunkActionMaterialsError.set('');
    const plantation = entry?.plantationId
      ? this.plantations().find((item) => item.id === entry.plantationId)
      : undefined;
    this.chunkActionForm.reset({
      itemId: entry?.itemId ?? '',
      quantity: entry?.quantity ?? null,
      outputType: plantation?.expected_yield_type ?? '',
      plantationId: entry?.plantationId ?? '',
      gradeName: entry?.gradeName ?? 'Grade A',
      entryDate: entry?.entryDate ?? getTodayDate(),
      notes: entry?.notes ?? '',
    });
    this.setChunkActionInventoryValidators(ACTIONS_REQUIRING_INVENTORY.has(action.code));
    this.setChunkActionHarvestValidators(action.code === 'HARVESTING');

    if (action.code === 'HARVESTING' && !entry) {
      this.initializeHarvestSelection(chunk.id);
    }

    if (ACTIONS_WITH_INVENTORY.has(action.code)) {
      void this.loadChunkActionMaterials(action.code);
    }
  }

  private canEdit(): boolean {
    return this.role() === 'OWNER' || this.role() === 'SUPERVISOR';
  }

  private setChunkActionInventoryValidators(required: boolean): void {
    const { itemId, quantity } = this.chunkActionForm.controls;
    if (required) {
      itemId.setValidators(Validators.required);
      quantity.setValidators([Validators.required, Validators.min(0.01)]);
    } else {
      itemId.clearValidators();
      quantity.clearValidators();
    }
    itemId.updateValueAndValidity({ emitEvent: false });
    quantity.updateValueAndValidity({ emitEvent: false });
  }

  private setChunkActionHarvestValidators(required: boolean): void {
    const { outputType, plantationId, gradeName, quantity } = this.chunkActionForm.controls;
    if (required) {
      outputType.setValidators(Validators.required);
      plantationId.setValidators(Validators.required);
      gradeName.setValidators(Validators.required);
      quantity.setValidators([Validators.required, Validators.min(0.01)]);
    } else {
      outputType.clearValidators();
      plantationId.clearValidators();
      gradeName.clearValidators();
      if (!this.actionRequiresInventory()) quantity.clearValidators();
    }
    outputType.updateValueAndValidity({ emitEvent: false });
    plantationId.updateValueAndValidity({ emitEvent: false });
    gradeName.updateValueAndValidity({ emitEvent: false });
    quantity.updateValueAndValidity({ emitEvent: false });
  }

  public closeChunkActionForm(force = false): void {
    if (this.busy() && !force) return;
    this.chunkActionMaterialsRequestId += 1;
    this.activeChunkAction.set(null);
    this.editingChunkActionEntry.set(null);
    this.chunkActionMaterials.set([]);
    this.chunkActionMaterialsLoading.set(false);
    this.chunkActionMaterialsError.set('');
  }

  public selectHarvestChunk(chunkId: string): void {
    if (this.editingChunkActionEntry()) return;
    const context = this.activeChunkAction();
    const chunk = this.harvestableChunks().find((item) => item.id === chunkId);
    if (!context || context.action.code !== 'HARVESTING' || !chunk) {
      this.errorMessage.set('Select an active chunk with Harvesting enabled.');
      return;
    }
    if (context.chunk.id === chunk.id) return;

    this.activeChunkAction.set({ ...context, chunk });
    this.chunkActionForm.patchValue({
      outputType: '',
      plantationId: '',
      gradeName: 'Grade A',
      quantity: null,
    });
    this.initializeHarvestSelection(chunk.id);
  }

  private initializeHarvestSelection(chunkId: string): void {
    const outputTypes = this.harvestOutputTypesFor(chunkId);
    if (outputTypes.length === 1) {
      this.selectHarvestOutputType(outputTypes[0]);
    }
  }

  public selectHarvestOutputType(outputType: ExpectedYieldType): void {
    const context = this.activeChunkAction();
    if (
      !context ||
      context.action.code !== 'HARVESTING' ||
      !this.harvestOutputTypesFor(context.chunk.id).includes(outputType)
    ) {
      this.errorMessage.set('Select an output type defined by plantation in this chunk.');
      return;
    }
    this.chunkActionForm.patchValue({ outputType, plantationId: '', quantity: null });
    const matchingPlantations = this.harvestPlantationsFor(context.chunk.id, outputType);
    if (matchingPlantations.length === 1) {
      this.chunkActionForm.controls.plantationId.setValue(matchingPlantations[0].plantationId);
    }
  }

  public selectHarvestPlantation(plantationId: string): void {
    const context = this.activeChunkAction();
    const outputType = this.chunkActionForm.controls.outputType.value;
    const plantation = context?.action.code === 'HARVESTING' && outputType
      ? this.harvestPlantationsFor(context.chunk.id, outputType)
        .find((item) => item.plantationId === plantationId)
      : undefined;
    if (!plantation) {
      this.errorMessage.set('Select a crop planted under this output type in the selected chunk.');
      return;
    }
    this.chunkActionForm.patchValue({ plantationId: plantation.plantationId, quantity: null });
  }

  public selectHarvestGrade(gradeName: string): void {
    if (HARVEST_GRADES.has(gradeName)) {
      this.chunkActionForm.controls.gradeName.setValue(gradeName);
    }
  }

  public async saveChunkAction(): Promise<void> {
    const context = this.activeChunkAction();
    if (!context || this.busy()) return;
    this.clearMessages();
    const value = this.chunkActionForm.getRawValue();
    const actionCode = context.action.code;
    if (actionCode === 'PLANTATION') return;
    if (this.chunkActionForm.controls.entryDate.invalid || this.chunkActionForm.controls.notes.invalid) {
      this.chunkActionForm.controls.entryDate.markAsTouched();
      this.chunkActionForm.controls.notes.markAsTouched();
      this.errorMessage.set('Enter a valid activity date and notes of 2,000 characters or fewer.');
      return;
    }

    const itemId = value.itemId || null;
    const quantity = value.quantity;
    if (this.actionRequiresInventory() && (!itemId || quantity === null || quantity <= 0)) {
      this.errorMessage.set('Select a Godown item and enter the quantity used.');
      return;
    }
    if (!this.actionNeedsHarvestDetails() &&
      ((itemId === null) !== (quantity === null) || (quantity !== null && quantity <= 0))) {
      this.errorMessage.set('Select a Godown item and enter a positive quantity together.');
      return;
    }
    if (itemId) {
      const material = this.chunkActionMaterials().find((item) => item.id === itemId);
      if (!material) {
        this.errorMessage.set('The selected Godown material is no longer available.');
        return;
      }
      const availableQuantity = this.effectiveChunkActionMaterialQuantity(material);
      if (quantity !== null && quantity > availableQuantity) {
        this.errorMessage.set(
          `${material.name} has only ${availableQuantity} ${material.unit} available.`,
        );
        return;
      }
    }

    const harvestPlantation = this.actionNeedsHarvestDetails()
      ? this.selectedHarvestPlantation()
      : null;
    if (this.actionNeedsHarvestDetails()) {
      if (
        !harvestPlantation ||
        !value.outputType ||
        harvestPlantation.outputType !== value.outputType ||
        !value.gradeName.trim() ||
        quantity === null ||
        !Number.isFinite(quantity) ||
        quantity <= 0
      ) {
        this.errorMessage.set('Select the planted crop and grade, then enter a positive harvest quantity.');
        return;
      }
    }

    const farmId = normalizeFarmId(this.farmId);
    if (!farmId) {
      this.errorMessage.set('Farm ID is invalid.');
      return;
    }
    const editingEntry = this.editingChunkActionEntry();
    const input: SaveChunkActionEntryInput = {
      farmId,
      chunkId: context.chunk.id,
      actionCode,
      entryDate: value.entryDate,
      itemId,
      plantationId: harvestPlantation?.plantationId ?? null,
      unit: harvestPlantation?.unit ?? null,
      cropName: harvestPlantation?.outputName ?? null,
      gradeName: this.actionNeedsHarvestDetails() ? value.gradeName.trim() : null,
      quantity: this.actionNeedsHarvestDetails() ? quantity : itemId ? quantity : null,
      waterQuantity: editingEntry?.waterQuantity ?? null,
      waterUnit: editingEntry?.waterUnit ?? null,
      durationMinutes: editingEntry?.durationMinutes ?? null,
      totalBoxes: editingEntry?.totalBoxes ?? null,
      weightKg: editingEntry?.weightKg ?? null,
      notes: value.notes.trim() || null,
    };

    this.busy.set(true);
    try {
      const savedEntry = editingEntry
        ? await this.workspaceService.updateChunkActionEntry(editingEntry.id, input)
        : await this.workspaceService.saveChunkActionEntry(input);
      this.chunkActionEntries.update((entries) =>
        [savedEntry, ...entries.filter((entry) => entry.id !== savedEntry.id)]
          .sort((a, b) =>
            b.entryDate.localeCompare(a.entryDate) ||
            b.createdAt.localeCompare(a.createdAt),
          ),
      );
      const costDelta = savedEntry.materialCost - (editingEntry?.materialCost ?? 0);
      if (costDelta !== 0) {
        this.applyGodownInputCost([{
          chunkId: savedEntry.chunkId,
          totalCost: costDelta,
        }]);
      }
      this.closeChunkActionForm(true);
      this.notifications.success(
        editingEntry
          ? `${context.action.label} entry updated for ${context.chunk.plot_code}.`
          : `${context.action.label} recorded for ${context.chunk.plot_code}.`,
      );
    } catch (error) {
      this.errorMessage.set(error instanceof Error ? error.message : 'Could not save this chunk action.');
    } finally {
      this.busy.set(false);
    }
  }

  private async loadChunkActionMaterials(actionCode: ChunkActionCode): Promise<void> {
    const requestId = ++this.chunkActionMaterialsRequestId;
    this.chunkActionMaterialsLoading.set(true);
    try {
      const items = await this.godownService.getItems(this.requireValidFarmId());
      if (
        requestId !== this.chunkActionMaterialsRequestId ||
        this.activeChunkAction()?.action.code !== actionCode
      ) {
        return;
      }
      const categories = INVENTORY_CATEGORIES_BY_ACTION[actionCode] ?? [];
      this.chunkActionMaterials.set(items.filter((item) =>
        item.isActive &&
        categories.includes(item.category),
      ));
    } catch (error) {
      if (requestId === this.chunkActionMaterialsRequestId) {
        this.chunkActionMaterialsError.set(
          error instanceof Error ? error.message : 'Godown materials could not be loaded.',
        );
      }
    } finally {
      if (requestId === this.chunkActionMaterialsRequestId) {
        this.chunkActionMaterialsLoading.set(false);
      }
    }
  }

  public openPlantationForm(chunkId: string, plantation?: ChunkPlantation): void {
    if (this.chunks().some((chunk) => chunk.id === chunkId && chunk.isDisabled)) {
      return;
    }
    this.clearMessages();
    this.plantationChunkId.set(chunkId);
    this.editingPlantation.set(plantation ?? null);
    this.plantationForm.controls.expectedYieldType.enable({ emitEvent: false });
    this.plantationForm.controls.expectedYieldUnit.enable({ emitEvent: false });
    this.plantationOutputLock.set(null);
    this.setPlantingMaterialValidators(!plantation);
    this.plantationForm.reset({
      expectedYieldType: plantation?.expected_yield_type ?? 'FRUIT',
      outputName: plantation?.output_name ?? '',
      expectedYieldQty: plantation?.expected_yield_qty ?? null,
      expectedYieldUnit: plantation?.expected_yield_unit ?? 'kg',
      materialItemId: '',
      materialQuantity: null,
    });
    if (plantation) {
      this.updatePlantationOutputLock(plantation.output_name);
    }
    if (!plantation) {
      this.plantationMaterials.set([]);
      this.plantationMaterialsError.set('');
      this.plantationMaterialsLoading.set(true);
      void Promise.all([
        this.godownService.getItems(this.requireValidFarmId()),
        this.godownService.getStockSummary(this.requireValidFarmId()),
      ]).then(([items, stocks]) => {
        const availableStockByItemId = new Map(
          stocks.map((stock) => [stock.itemId, stock.availableQty]),
        );
        this.plantationMaterials.set(
          items.flatMap((item) => {
            const availableQty = availableStockByItemId.get(item.id) ?? 0;
            return item.category === 'PLANTATION' &&
              item.isActive &&
              availableQty > 0
              ? [{ ...item, availableQty }]
              : [];
          }),
        );
      }).catch((error: unknown) => {
        this.plantationMaterialsError.set(
          error instanceof Error ? error.message : 'Planting materials could not be loaded.',
        );
      }).finally(() => this.plantationMaterialsLoading.set(false));
    }
  }

  public availablePlantingMaterialQuantity(): number | null {
    const itemId = this.plantationForm.controls.materialItemId.value;
    return this.plantationMaterials().find((item) => item.id === itemId)?.availableQty ?? null;
  }

  public plantingMaterialQuantityExceedsStock(): boolean {
    const quantity = this.plantationForm.controls.materialQuantity.value;
    const availableQuantity = this.availablePlantingMaterialQuantity();
    return quantity !== null &&
      availableQuantity !== null &&
      quantity > availableQuantity;
  }

  public plantingMaterialLabel(item: GodownItem & { availableQty: number }): string {
    const itemName = item.variety ? `${item.name} (${item.variety})` : item.name;
    return `${itemName} (${item.availableQty} ${item.unit} available)`;
  }

  public closePlantationForm(): void {
    this.plantationChunkId.set('');
    this.editingPlantation.set(null);
    this.plantationForm.controls.expectedYieldType.enable({ emitEvent: false });
    this.plantationForm.controls.expectedYieldUnit.enable({ emitEvent: false });
    this.plantationOutputLock.set(null);
    this.plantationMaterialsError.set('');
    this.setPlantingMaterialValidators(false);
    this.plantationForm.reset({
      expectedYieldType: 'FRUIT',
      outputName: '',
      expectedYieldQty: null,
      expectedYieldUnit: 'kg',
      materialItemId: '',
      materialQuantity: null,
    });
  }

  public selectPlantingMaterial(itemId: string): void {
    const control = this.plantationForm.controls.materialItemId;
    control.setValue(itemId);
    control.markAsDirty();
    control.markAsTouched();
    const material = this.plantationMaterials().find((item) => item.id === itemId);
    if (material) {
      const outputName = this.plantationForm.controls.outputName;
      if (!outputName.dirty) {
        outputName.setValue(
          material.name.trim().replace(/\s+(?:sapling|seeds?)$/i, '').trim() || material.name.trim(),
        );
      }
      this.updatePlantationOutputLock(outputName.value);
    }
  }

  public updatePlantationOutputLockForName(): void {
    this.updatePlantationOutputLock(this.plantationForm.controls.outputName.value);
  }

  private updatePlantationOutputLock(outputName: string): void {
    const currentPlantationId = this.editingPlantation()?.id;
    const nameKey = outputName.trim().toLowerCase();
    const previous = nameKey ? this.plantations().find((plantation) =>
      plantation.chunk_id === this.plantationChunkId() &&
      plantation.id !== currentPlantationId &&
      plantation.output_name.trim().toLowerCase() === nameKey,
    ) : undefined;
    this.plantationOutputLock.set(previous ? {
      expected_yield_type: previous.expected_yield_type,
      expected_yield_unit: previous.expected_yield_unit,
    } : null);
    const outputType = this.plantationForm.controls.expectedYieldType;
    const outputUnit = this.plantationForm.controls.expectedYieldUnit;
    outputType.enable({ emitEvent: false });
    outputUnit.enable({ emitEvent: false });
    if (previous) {
      outputType.setValue(previous.expected_yield_type, { emitEvent: false });
      outputUnit.setValue(previous.expected_yield_unit, { emitEvent: false });
      outputType.disable({ emitEvent: false });
      outputUnit.disable({ emitEvent: false });
    }
  }

  public async toggleChunkStatus(chunk: Plot, isDisabled: boolean): Promise<void> {
    if (this.chunkStatusChangingIds().has(chunk.id)) {
      return;
    }
    const previousDisabled = this.chunks().find((current) => current.id === chunk.id)?.isDisabled ?? chunk.isDisabled;
    this.chunks.update((chunks) =>
      chunks.map((current) =>
        current.id === chunk.id ? { ...current, isDisabled } : current,
      ),
    );
    this.chunkStatusChangingIds.update((ids) => new Set(ids).add(chunk.id));
    try {
      const updatedChunk = await this.workspaceService.toggleChunkStatus(chunk.id, isDisabled);
      this.chunks.update((chunks) =>
        chunks.map((current) =>
          current.id === updatedChunk.id ? { ...current, isDisabled: updatedChunk.isDisabled } : current,
        ),
      );
    } catch (error) {
      this.chunks.update((chunks) =>
        chunks.map((current) =>
          current.id === chunk.id ? { ...current, isDisabled: previousDisabled } : current,
        ),
      );
      this.notifications.error(error instanceof Error ? error.message : 'Could not update this chunk.');
    } finally {
      this.chunkStatusChangingIds.update((ids) => {
        const remaining = new Set(ids);
        remaining.delete(chunk.id);
        return remaining;
      });
    }
  }

  public async savePlantation(): Promise<void> {
    this.clearMessages();
    if (!this.plantationChunkId() || this.plantationForm.invalid) {
      this.plantationForm.markAllAsTouched();
      return;
    }
    const value = this.plantationForm.getRawValue();
    if (value.expectedYieldQty === null) {
      this.plantationForm.controls.expectedYieldQty.markAsTouched();
      return;
    }
    const editingPlantation = this.editingPlantation();
    let plantName = editingPlantation?.plant_name ?? '';
    const outputName = value.outputName.trim();
    const plantCategory = editingPlantation?.plant_category ?? null;
    let plantCount = editingPlantation?.plant_count ?? 0;
    if (!this.editingPlantation()) {
      const material = this.plantationMaterials().find((item) => item.id === value.materialItemId);
      const quantity = Number(value.materialQuantity);
      if (!material || !Number.isFinite(quantity) || quantity <= 0) {
        this.errorMessage.set('Select a planting material with available Godown stock and enter its quantity.');
        return;
      }
      if (quantity > material.availableQty) {
        this.errorMessage.set(`${material.name} has only ${material.availableQty} ${material.unit} available in Godown.`);
        return;
      }
      if (!Number.isSafeInteger(quantity)) {
        this.errorMessage.set('Planting quantity must be a whole number because it also sets the plant count.');
        return;
      }
      plantName = material.name;
      plantCount = quantity;
    }
    const input: PlantationInput = {
      chunkId: this.plantationChunkId(),
      plantName,
      outputName,
      plantCategory,
      plantCount,
      expectedYieldType: value.expectedYieldType,
      expectedYieldQty: value.expectedYieldQty,
      expectedYieldUnit: value.expectedYieldUnit.trim(),
      plantedDate: editingPlantation?.planted_date ?? getTodayDate(),
      ...(!this.editingPlantation() && value.materialItemId
        ? { materialItemId: value.materialItemId, materialQuantity: Number(value.materialQuantity) }
        : {}),
    };
    this.busy.set(true);
    try {
      const savedPlantation = editingPlantation
        ? await this.workspaceService.updatePlantation(this.requireValidFarmId(), editingPlantation.id, input)
        : await this.workspaceService.addPlantation(this.requireValidFarmId(), input);
      this.plantations.update((plantations) => {
        if (editingPlantation) {
          return plantations.map((plantation) =>
            plantation.id === savedPlantation.id ? savedPlantation : plantation,
          );
        }
        return [...plantations, savedPlantation];
      });
      if (!editingPlantation && savedPlantation.material_cost) {
        this.applyGodownInputCost([{
          chunkId: savedPlantation.chunk_id,
          totalCost: savedPlantation.material_cost,
        }]);
      }
      this.closePlantationForm();
      this.notifications.success('Plantation saved.');
    } catch (error) {
      this.errorMessage.set(error instanceof Error ? error.message : 'Could not save this plantation.');
    } finally {
      this.busy.set(false);
    }
  }

  private setPlantingMaterialValidators(required: boolean): void {
    const materialItemId = this.plantationForm.controls.materialItemId;
    const materialQuantity = this.plantationForm.controls.materialQuantity;
    if (required) {
      materialItemId.setValidators(Validators.required);
      materialQuantity.setValidators([
        Validators.required,
        Validators.min(1),
        Validators.pattern(/^\d+$/),
      ]);
    } else {
      materialItemId.clearValidators();
      materialQuantity.clearValidators();
    }
    materialItemId.updateValueAndValidity({ emitEvent: false });
    materialQuantity.updateValueAndValidity({ emitEvent: false });
  }

  public async deletePlantation(plantation: ChunkPlantation): Promise<void> {
    const currentPlantations = this.plantations();
    const index = currentPlantations.findIndex((current) => current.id === plantation.id);
    if (index < 0) {
      return;
    }
    this.plantations.update((items) => items.filter((item) => item.id !== plantation.id));
    try {
      const deleted = await this.workspaceService.deletePlantation(this.requireValidFarmId(), plantation.id);
      if (!deleted) {
        throw new Error('Could not delete this plantation.');
      }
      this.notifications.success('Plantation deleted.');
    } catch (error) {
      this.plantations.update((items) => {
        if (items.some((item) => item.id === plantation.id)) {
          return items;
        }
        const restored = [...items];
        restored.splice(Math.min(index, restored.length), 0, plantation);
        return restored;
      });
      this.notifications.error(error instanceof Error ? error.message : 'Could not delete this plantation.');
    }
  }

  public async addFertilizer(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    this.clearMessages();
    const name = this.fertilizerName().trim();
    const totalQuantity = Number(this.fertilizerInitialQuantity());
    if (!name) {
      this.errorMessage.set('Enter a fertilizer name.');
      return;
    }
    if (!this.isValidStockQuantity(totalQuantity, true)) {
      this.errorMessage.set('Initial stock must be a non-negative number with at most two decimal places.');
      return;
    }
    this.busy.set(true);
    try {
      const farmId = this.requireValidFarmId();
      await this.workspaceService.addFertilizer(farmId, name, this.fertilizerUnit(), totalQuantity);
      this.fertilizerName.set('');
      this.fertilizerInitialQuantity.set('0');
      const freshMaster = await this.workspaceService.getMasterData(farmId);
      this.applyMasterData(freshMaster);
      this.notifications.success('Fertilizer added.');
    } catch (error) {
      this.errorMessage.set(error instanceof Error ? error.message : 'Could not add this fertilizer.');
    } finally {
      this.busy.set(false);
    }
  }

  public openFertilizerRestock(fertilizer: Fertilizer): void {
    if (!fertilizer.is_active || this.fertilizerStockChangingIds().has(fertilizer.id)) {
      return;
    }
    this.fertilizerRestockEditorId.set(fertilizer.id);
    this.fertilizerRestockQuantity.set('');
    this.errorMessage.set('');
  }

  public cancelFertilizerRestock(): void {
    this.fertilizerRestockEditorId.set(null);
    this.fertilizerRestockQuantity.set('');
  }

  public async addFertilizerStock(fertilizer: Fertilizer, event: SubmitEvent): Promise<void> {
    event.preventDefault();
    this.clearMessages();
    const addedQuantity = Number(this.fertilizerRestockQuantity());
    if (!this.isValidStockQuantity(addedQuantity, false)) {
      this.errorMessage.set('Added stock must be greater than zero with at most two decimal places.');
      return;
    }
    if (this.fertilizerStockChangingIds().has(fertilizer.id)) {
      return;
    }
    this.fertilizerStockChangingIds.update((ids) => new Set(ids).add(fertilizer.id));
    try {
      const updated = await this.workspaceService.addFertilizerStock(fertilizer.id, addedQuantity);
      this.fertilizers.update((fertilizers) =>
        fertilizers.map((current) => current.id === fertilizer.id ? updated : current),
      );
      this.cancelFertilizerRestock();
      this.notifications.success(`Added ${this.formatStockQuantity(addedQuantity)} ${fertilizer.default_unit} to ${fertilizer.name}.`);
    } catch (error) {
      this.notifications.error(error instanceof Error ? error.message : 'Could not add fertilizer stock.');
    } finally {
      this.fertilizerStockChangingIds.update((ids) => {
        const remaining = new Set(ids);
        remaining.delete(fertilizer.id);
        return remaining;
      });
    }
  }

  public applyFertilizerConsumption(
    consumption: Array<{ fertilizerId: string; quantity: number }>,
  ): void {
    const consumedById = new Map<string, number>();
    for (const item of consumption) {
      consumedById.set(item.fertilizerId, (consumedById.get(item.fertilizerId) ?? 0) + item.quantity);
    }
    this.fertilizers.update((fertilizers) => fertilizers.map((fertilizer) => {
      const usedQuantity = fertilizer.usedQuantity + (consumedById.get(fertilizer.id) ?? 0);
      return {
        ...fertilizer,
        usedQuantity,
        remainingQuantity: Math.max(0, fertilizer.totalQuantity - usedQuantity),
      };
    }));
  }

  public applyGodownInputCost(consumption: Array<{ chunkId: string; totalCost: number }>): void {
    const additionalByChunk = new Map<string, number>();
    for (const item of consumption) {
      additionalByChunk.set(
        item.chunkId,
        (additionalByChunk.get(item.chunkId) ?? 0) + item.totalCost,
      );
    }
    this.chunkInputCosts.update((costs) => {
      const totals = new Map(costs.map((item) => [item.chunkId, item.totalCost]));
      for (const [chunkId, amount] of additionalByChunk) {
        totals.set(chunkId, (totals.get(chunkId) ?? 0) + amount);
      }
      return [...totals].map(([chunkId, totalCost]) => ({ chunkId, totalCost }));
    });
  }

  public formatStockQuantity(value: number): string {
    return new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(value);
  }

  public async setFertilizerActive(
    fertilizer: Fertilizer,
    isActive: boolean,
  ): Promise<void> {
    if (this.fertilizerStatusChangingIds().has(fertilizer.id)) {
      return;
    }
    if (!isActive && this.fertilizerRestockEditorId() === fertilizer.id) {
      this.cancelFertilizerRestock();
    }
    const previousIsActive = this.fertilizers().find((current) => current.id === fertilizer.id)?.is_active
      ?? fertilizer.is_active;
    this.fertilizers.update((fertilizers) =>
      fertilizers.map((current) =>
        current.id === fertilizer.id ? { ...current, is_active: isActive } : current,
      ),
    );
    this.fertilizerStatusChangingIds.update((ids) => new Set(ids).add(fertilizer.id));
    try {
      const updated = await this.workspaceService.setFertilizerActive(
        this.requireValidFarmId(),
        fertilizer.id,
        isActive,
      );
      if (!updated) {
        throw new Error('Could not update this fertilizer.');
      }
      this.fertilizers.update((fertilizers) =>
        fertilizers.map((current) =>
          current.id === fertilizer.id ? { ...current, is_active: isActive } : current,
        ),
      );
    } catch (error) {
      this.fertilizers.update((fertilizers) =>
        fertilizers.map((current) =>
          current.id === fertilizer.id ? { ...current, is_active: previousIsActive } : current,
        ),
      );
      this.notifications.error(error instanceof Error ? error.message : 'Could not update this fertilizer.');
    } finally {
      this.fertilizerStatusChangingIds.update((ids) => {
        const remaining = new Set(ids);
        remaining.delete(fertilizer.id);
        return remaining;
      });
    }
  }

  private ensureChunkActionsLoaded(): Promise<boolean> {
    const farmId = normalizeFarmId(this.farmId);
    if (!farmId) {
      return Promise.resolve(false);
    }
    if (this.chunkActionsLoadedFarmId === farmId) {
      return Promise.resolve(true);
    }
    if (this.chunkActionsRequest) {
      return this.chunkActionsRequest;
    }

    this.chunkActionSettingsLoading.set(true);
    let request: Promise<boolean>;
    request = this.chunkActionsService.getActive().then((actions) => {
      if (farmId !== this.farmId) {
        return false;
      }
      this.farmChunkActions.set(actions);
      this.chunkActionsLoadedFarmId = farmId;
      return true;
    }).catch((error: unknown) => {
      if (farmId === this.farmId) {
        const message = error instanceof Error ? error.message : 'Could not load active chunk actions.';
        this.errorMessage.set(message);
        this.notifications.error(message);
      }
      return false;
    }).finally(() => {
      if (this.chunkActionsRequest === request) {
        this.chunkActionsRequest = undefined;
        this.chunkActionSettingsLoading.set(false);
      }
    });
    this.chunkActionsRequest = request;
    return request;
  }

  private async syncFarmChunkActions(actionCodes: ChunkActionCode[]): Promise<void> {
    const farmId = normalizeFarmId(this.farmId);
    if (!farmId || this.syncingFarmActions()) {
      return;
    }

    this.syncingFarmActions.set(true);
    this.errorMessage.set('');
    try {
      const actions = await this.workspaceService.syncFarmChunkActions(farmId, actionCodes);
      if (farmId !== this.farmId) {
        return;
      }
      this.selectedFarmActionCodes.set(actions.map((action) => action.code));
      this.chunks.update((chunks) => chunks.map((chunk) => ({ ...chunk, actions })));
    } catch (error) {
      if (farmId === this.farmId) {
        const message = error instanceof Error ? error.message : 'Could not update chunk actions.';
        this.errorMessage.set(message);
        this.notifications.error(message);
      }
    } finally {
      if (farmId === this.farmId) {
        this.syncingFarmActions.set(false);
      }
    }
  }

  public async loadWorkspace(force = false, showLoading = true): Promise<void> {
    const farmId = normalizeFarmId(this.farmId);
    if (!farmId || !this.shouldLoadWorkspaceData()) {
      return;
    }
    if (!force && this.workspaceDataLoadedFarmId === farmId) {
      return;
    }
    if (this.workspaceLoadPromise) {
      return this.workspaceLoadPromise;
    }
    const requestId = ++this.workspaceRequestId;
    const request = this.fetchWorkspaceData(farmId, requestId, showLoading);
    this.workspaceLoadPromise = request;
    try {
      await request;
    } finally {
      if (this.workspaceLoadPromise === request) {
        this.workspaceLoadPromise = undefined;
      }
    }
  }

  public async refreshWorkspaceData(): Promise<void> {
    const farmId = normalizeFarmId(this.farmId);
    if (!farmId || !this.shouldLoadWorkspaceData()) {
      return;
    }
    if (this.workspaceLoadPromise) {
      await this.workspaceLoadPromise;
    }
    if (farmId !== normalizeFarmId(this.farmId) || !this.shouldLoadWorkspaceData()) {
      return;
    }
    await this.loadWorkspace(true, false);
  }

  public async loadInsightsContext(): Promise<void> {
    const farmId = normalizeFarmId(this.farmId);
    if (!farmId || !this.isInsightsRoute()) {
      return;
    }
    if (this.insightsContextLoadedFarmId === farmId) {
      return;
    }
    if (this.insightsContextPromise) {
      return this.insightsContextPromise;
    }

    const requestId = ++this.insightsContextRequestId;
    const request = this.fetchInsightsContext(farmId, requestId);
    this.insightsContextPromise = request;
    try {
      await request;
    } finally {
      if (this.insightsContextPromise === request) {
        this.insightsContextPromise = undefined;
      }
    }
  }

  private async fetchInsightsContext(farmId: string, requestId: number): Promise<void> {
    this.errorMessage.set('');
    try {
      const [masterData, plantations] = await Promise.all([
        this.workspaceService.getMasterData(farmId, (fresh) => {
          if (requestId === this.insightsContextRequestId) {
            this.applyMasterData(fresh);
          }
        }),
        this.workspaceService.getPlantations(farmId, (fresh) => {
          if (requestId === this.insightsContextRequestId) {
            this.plantations.set(fresh);
          }
        }),
      ]);
      if (requestId !== this.insightsContextRequestId || farmId !== this.farmId) {
        return;
      }
      this.applyMasterData(masterData);
      this.plantations.set(plantations);
      if (this.farm()) {
        this.insightsContextLoadedFarmId = farmId;
      }
    } catch (error) {
      if (requestId !== this.insightsContextRequestId || farmId !== this.farmId) {
        return;
      }
      const message = error instanceof Error ? error.message : 'Could not load farm insights context.';
      this.errorMessage.set(message);
      this.notifications.error(message);
    }
  }

  private async fetchWorkspaceData(
    farmId: string,
    requestId: number,
    showLoading: boolean,
  ): Promise<void> {
    if (!farmId) {
      this.redirectInvalidFarmId();
      return;
    }
    if (showLoading) {
      this.loading.set(true);
    }
    this.errorMessage.set('');
    try {
      const [masterData, plantations, chunkInputCosts, actionEntries] = await Promise.all([
        this.workspaceService.getMasterData(farmId, (fresh) => {
          if (requestId === this.workspaceRequestId) {
            this.applyMasterData(fresh);
          }
        }),
        this.workspaceService.getPlantations(farmId, (fresh) => {
          if (requestId === this.workspaceRequestId) {
            this.plantations.set(fresh);
          }
        }),
        this.godownService.getChunkInputCosts(farmId),
        this.workspaceService.getChunkActionEntries(farmId),
      ]);
      if (requestId !== this.workspaceRequestId) {
        return;
      }
      this.applyMasterData(masterData);
      this.plantations.set(plantations);
      this.chunkInputCosts.set(chunkInputCosts);
      this.chunkActionEntries.set(actionEntries);
      if (this.farm()) {
        this.workspaceDataLoadedFarmId = farmId;
      }
    } catch (error) {
      if (requestId !== this.workspaceRequestId) {
        return;
      }
      if (showLoading) {
        this.farm.set(null);
        this.role.set(null);
      }
      this.errorMessage.set(error instanceof Error ? error.message : 'Could not load this farm workspace.');
    } finally {
      if (showLoading && requestId === this.workspaceRequestId) {
        this.loading.set(false);
      }
    }
  }

  private currentFarmSection(
    segments = this.router.url.split(/[?#]/, 1)[0].split('/').filter(Boolean),
  ): string {
    const childPath = this.route.snapshot.firstChild?.routeConfig?.path;
    return childPath ?? segments[2] ?? '';
  }

  private shouldLoadWorkspaceData(): boolean {
    const section = this.currentFarmSection();
    const segments = this.router.url.split(/[?#]/, 1)[0].split('/').filter(Boolean);
    const subSection = segments[3] ?? '';
    return (section === 'chunks' && (!subSection || subSection === 'entry'))
      || (section === 'workspace' && (!subSection || subSection === 'entry'));
  }

  private isInsightsRoute(): boolean {
    const section = this.currentFarmSection();
    return section === 'insights' || section === 'analytics';
  }

  private loadFarmShell(farmId: string): void {
    const farm = this.authState.farms().find((item) => item.id === farmId);
    if (!farm) {
      this.farm.set(null);
      this.role.set(null);
      this.errorMessage.set('You do not have access to this farm workspace.');
      this.loading.set(false);
      return;
    }
    this.farm.set(farm);
    const role = farm.role === 'Owner'
      ? 'OWNER'
      : farm.role === 'Supervisor'
        ? 'SUPERVISOR'
        : 'WORKER';
    this.role.set(role);
    this.errorMessage.set('');
    this.loading.set(false);
  }

  private requireValidFarmId(): string {
    const farmId = normalizeFarmId(this.farmId);
    if (!farmId) {
      throw new Error('Farm ID is invalid.');
    }
    return farmId;
  }

  private redirectInvalidFarmId(): void {
    this.workspaceRequestId += 1;
    this.workspaceDataLoadedFarmId = '';
    this.workspaceLoadPromise = undefined;
    this.farmId = '';
    this.authState.setActiveFarmId('');
    this.farm.set(null);
    this.role.set(null);
    this.loading.set(false);
    this.errorMessage.set('');
    void this.router.navigate(['/farms', 'my-farms'], { replaceUrl: true });
  }

  private applyMasterData(masterData: Awaited<ReturnType<FarmWorkspaceService['getMasterData']>>): void {
    const currentUserId = this.authState.user()?.id;
    const currentUserRoles = masterData.members
      .filter((member) => member.user_id === currentUserId && member.is_active)
      .map((member) => member.role);
    if (!currentUserRoles.length) {
      this.farm.set(null);
      this.role.set(null);
      this.errorMessage.set('You do not have access to this farm workspace.');
      return;
    }

    this.farm.set(masterData.farm);
    this.chunks.set(masterData.chunks);
    this.fertilizers.set(masterData.fertilizers);
    this.members.set(masterData.members);
    this.farmActionUsageCounts.set(masterData.actionUsageCounts);
    this.selectedFarmActionCodes.set(masterData.effectiveActions.map((action) => action.code));
    const role = currentUserRoles.includes('SUPERVISOR')
      ? 'SUPERVISOR'
      : currentUserRoles.includes('OWNER')
        ? 'OWNER'
        : 'WORKER';
    this.role.set(role);
  }

  private parseChunkCodes(raw: string): string[] | null {
    try {
      return parseChunkCodeInput(raw);
    } catch (error) {
      this.errorMessage.set(error instanceof Error ? error.message : 'Use valid chunk codes.');
      return null;
    }
  }

  private clearMessages(): void {
    this.errorMessage.set('');
  }

  private isValidStockQuantity(value: number, allowZero: boolean): boolean {
    return Number.isFinite(value) &&
      value >= (allowZero ? 0 : 0.01) &&
      value <= 9999999999.99 &&
      Math.abs(value * 100 - Math.round(value * 100)) <= 1e-8;
  }

}