import { Component, computed, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { FormControl, FormGroup, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AuthStateService } from '../../core/auth/auth-state.service';
import { NotificationService } from '../../core/notifications/notification.service';
import {
  ChunkAction,
  ChunkActionCode,
  Fertilizer,
  Farm,
  Plot,
} from '../../shared/models/domain.models';
import { formatDateForDisplay, getTodayDate } from '../../shared/utils/local-date.util';
import { SmartTitleCasePipe } from '../../shared/pipes/smart-title-case.pipe';
import { normalizeFarmId } from '../../shared/utils/farm-id.util';
import {
  GodownItem,
  GodownService,
} from '../farm-workspace/godown/godown.service';
import {
  ChunkActionEntry,
  ChunkPlantation,
  FarmWorkspaceService,
  parseChunkCodeInput,
  PlantationInput,
  SaveChunkActionEntryInput,
} from './farm-workspace.service';

type WorkspaceRole = 'OWNER' | 'SUPERVISOR' | 'WORKER';
const WORKSPACE_SECTIONS = new Set(['entry', 'exports']);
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

  public readonly farm = signal<Awaited<ReturnType<FarmWorkspaceService['getMasterData']>>['farm'] | null>(null);
  public readonly switchableFarms = this.authState.farms;
  public readonly farmSwitcherOpen = signal(false);
  public readonly role = signal<WorkspaceRole | null>(null);
  public readonly chunks = signal<Awaited<ReturnType<FarmWorkspaceService['getMasterData']>>['chunks']>([]);
  public readonly fertilizers = signal<Awaited<ReturnType<FarmWorkspaceService['getMasterData']>>['fertilizers']>([]);
  public readonly members = signal<Awaited<ReturnType<FarmWorkspaceService['getMasterData']>>['members']>([]);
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
  public readonly plantationMaterials = signal<Array<GodownItem & { availableQty: number }>>([]);
  public readonly plantationMaterialsLoading = signal(false);
  public readonly plantationMaterialsError = signal('');
  public readonly activeChunkAction = signal<{ chunk: Plot; action: ChunkAction } | null>(null);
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
    expectedYieldType: new FormControl<
      'FRUIT' | 'GRAIN' | 'FLOWER' | 'VEGETABLE' | 'TIMBER' | 'OTHER'
    >('FRUIT', { nonNullable: true, validators: [Validators.required] }),
    expectedYieldQty: new FormControl<number | null>(null, { validators: [Validators.required, Validators.min(0)] }),
    expectedYieldUnit: new FormControl('kg', { nonNullable: true, validators: [Validators.required, Validators.maxLength(20)] }),
    materialItemId: new FormControl('', { nonNullable: true }),
    materialQuantity: new FormControl<number | null>(null),
  });
  public readonly chunkActionForm = new FormGroup({
    itemId: new FormControl('', { nonNullable: true }),
    quantity: new FormControl<number | null>(null),
    plantationId: new FormControl('', { nonNullable: true }),
    gradeName: new FormControl('Grade A', { nonNullable: true }),
    totalBoxes: new FormControl<number | null>(null),
    weightKg: new FormControl<number | null>(null),
  });

  private farmId = '';
  private workspaceRequestId = 0;
  private chunkActionMaterialsRequestId = 0;

  async ngOnInit(): Promise<void> {
    this.route.paramMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((params) => {
        const farmId = normalizeFarmId(params.get('farmId'));
        if (!farmId) {
          this.redirectInvalidFarmId();
          return;
        }
        this.farmId = farmId;
        this.authState.setActiveFarmId(this.farmId);
        this.farm.set(null);
        this.role.set(null);
        void this.loadWorkspace();
      });
  }

  public get showWorkspaceTabs(): boolean {
    const segments = this.router.url.split(/[?#]/, 1)[0].split('/').filter(Boolean);
    return segments.length === 4 &&
      segments[0] === 'farms' &&
      normalizeFarmId(segments[1]) !== null &&
      segments[2] === 'workspace' &&
      WORKSPACE_SECTIONS.has(segments[3]);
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
    const currentSection = segments[3] ?? '';
    const section = WORKSPACE_SECTIONS.has(currentSection) ? currentSection : 'entry';
    void this.router.navigate(['/farms', selectedFarmId, 'workspace', section]);
  }

  public navigateToDashboard(): void {
    void this.router.navigate(['/farms', 'managed']);
  }

  public plantationsFor(chunkId: string): ChunkPlantation[] {
    return this.plantations().filter((plantation) => plantation.chunk_id === chunkId);
  }

  public harvestPlantationsFor(chunkId: string): ChunkPlantation[] {
    const seenNames = new Set<string>();
    return this.plantationsFor(chunkId).filter((plantation) => {
      if (plantation.plant_count <= 0) return false;
      const key = plantation.plant_name.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
      if (seenNames.has(key)) return false;
      seenNames.add(key);
      return true;
    });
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
    try {
      const farmId = this.requireValidFarmId();
      await this.workspaceService.addChunks(farmId, chunkCodes);
      this.chunkCodes.set('');
      const freshMaster = await this.workspaceService.getMasterData(farmId);
      this.applyMasterData(freshMaster);
      this.notifications.success(`${chunkCodes.length} chunk${chunkCodes.length === 1 ? '' : 's'} added.`);
    } catch (error) {
      this.errorMessage.set(error instanceof Error ? error.message : 'Could not add chunks.');
    } finally {
      this.busy.set(false);
    }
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
    const { plantationId, gradeName, totalBoxes, weightKg } = this.chunkActionForm.controls;
    return plantationId.invalid || gradeName.invalid || totalBoxes.invalid || weightKg.invalid;
  }

  public selectedChunkActionMaterial(): GodownItem | null {
    const itemId = this.chunkActionForm.controls.itemId.value;
    return this.chunkActionMaterials().find((item) => item.id === itemId) ?? null;
  }

  public availableChunkActionMaterialQuantity(): number | null {
    return this.selectedChunkActionMaterial()?.availableQuantity ?? null;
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
      Number(item.availableQuantity ?? 0) > 0,
    );
  }

  public chunkActionMaterialHasStock(item: GodownItem): boolean {
    return Number(item.availableQuantity ?? 0) > 0;
  }

  public chunkActionMaterialLabel(item: GodownItem): string {
    const name = item.variety ? `${item.name} (${item.variety})` : item.name;
    return `${name} · ${item.availableQuantity ?? 0} ${item.unit} available`;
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
      return `${entry.cropName} · ${entry.weightKg} kg`;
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
  ): void {
    if (chunk.isDisabled || action.code === 'PLANTATION' || !this.canEdit()) {
      return;
    }
    this.clearMessages();
    this.activeChunkAction.set({ chunk, action });
    this.chunkActionMaterials.set([]);
    this.chunkActionMaterialsError.set('');
    this.chunkActionForm.reset({
      itemId: '',
      quantity: null,
      plantationId: '',
      gradeName: 'Grade A',
      totalBoxes: null,
      weightKg: null,
    });
    this.setChunkActionInventoryValidators(ACTIONS_REQUIRING_INVENTORY.has(action.code));
    this.setChunkActionHarvestValidators(action.code === 'HARVESTING');

    if (action.code === 'HARVESTING') {
      const plantedCrop = this.harvestPlantationsFor(chunk.id)[0];
      if (plantedCrop) {
        this.chunkActionForm.patchValue({
          plantationId: plantedCrop.id,
        });
      }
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
    const { plantationId, gradeName, totalBoxes, weightKg } = this.chunkActionForm.controls;
    if (required) {
      plantationId.setValidators(Validators.required);
      gradeName.setValidators(Validators.required);
      totalBoxes.setValidators([
        Validators.required,
        Validators.min(1),
        Validators.max(2147483647),
        Validators.pattern(/^\d+$/),
      ]);
      weightKg.setValidators([Validators.required, Validators.min(0.01)]);
    } else {
      plantationId.clearValidators();
      gradeName.clearValidators();
      totalBoxes.clearValidators();
      weightKg.clearValidators();
    }
    plantationId.updateValueAndValidity({ emitEvent: false });
    gradeName.updateValueAndValidity({ emitEvent: false });
    totalBoxes.updateValueAndValidity({ emitEvent: false });
    weightKg.updateValueAndValidity({ emitEvent: false });
  }

  public closeChunkActionForm(force = false): void {
    if (this.busy() && !force) return;
    this.chunkActionMaterialsRequestId += 1;
    this.activeChunkAction.set(null);
    this.chunkActionMaterials.set([]);
    this.chunkActionMaterialsLoading.set(false);
    this.chunkActionMaterialsError.set('');
  }

  public selectHarvestChunk(chunkId: string): void {
    const context = this.activeChunkAction();
    const chunk = this.harvestableChunks().find((item) => item.id === chunkId);
    if (!context || context.action.code !== 'HARVESTING' || !chunk) {
      this.errorMessage.set('Select an active chunk with Harvesting enabled.');
      return;
    }
    if (context.chunk.id === chunk.id) return;

    const plantation = this.harvestPlantationsFor(chunk.id)[0];
    this.activeChunkAction.set({ ...context, chunk });
    this.chunkActionForm.patchValue({
      plantationId: plantation?.id ?? '',
      gradeName: 'Grade A',
      totalBoxes: null,
      weightKg: null,
    });
  }

  public selectHarvestPlantation(plantationId: string): void {
    const context = this.activeChunkAction();
    const plantation = context?.action.code === 'HARVESTING'
      ? this.harvestPlantationsFor(context.chunk.id).find((item) => item.id === plantationId)
      : undefined;
    if (!plantation) {
      this.errorMessage.set('Select a crop planted on the selected chunk.');
      return;
    }
    this.chunkActionForm.controls.plantationId.setValue(plantation.id);
  }

  public async saveChunkAction(): Promise<void> {
    const context = this.activeChunkAction();
    if (!context || this.busy()) return;
    this.clearMessages();
    const value = this.chunkActionForm.getRawValue();
    const actionCode = context.action.code;
    if (actionCode === 'PLANTATION') return;

    const itemId = value.itemId || null;
    const quantity = value.quantity;
    if (this.actionRequiresInventory() && (!itemId || quantity === null || quantity <= 0)) {
      this.errorMessage.set('Select a Godown item and enter the quantity used.');
      return;
    }
    if ((itemId === null) !== (quantity === null) || (quantity !== null && quantity <= 0)) {
      this.errorMessage.set('Select a Godown item and enter a positive quantity together.');
      return;
    }
    if (itemId) {
      const material = this.chunkActionMaterials().find((item) => item.id === itemId);
      if (!material) {
        this.errorMessage.set('The selected Godown material is no longer available.');
        return;
      }
      if (quantity !== null && quantity > Number(material.availableQuantity ?? 0)) {
        this.errorMessage.set(
          `${material.name} has only ${material.availableQuantity ?? 0} ${material.unit} available.`,
        );
        return;
      }
    }

    const harvestPlantation = this.actionNeedsHarvestDetails()
      ? this.harvestPlantationsFor(context.chunk.id).find(
        (plantation) => plantation.id === value.plantationId,
      ) ?? null
      : null;
    if (this.actionNeedsHarvestDetails()) {
      if (
        !harvestPlantation ||
        !value.gradeName.trim() ||
        value.totalBoxes === null ||
        !Number.isSafeInteger(value.totalBoxes) ||
        value.totalBoxes < 1 ||
        value.weightKg === null ||
        value.weightKg <= 0
      ) {
        this.errorMessage.set('Enter the crop, grade, positive whole-number boxes, and harvest weight.');
        return;
      }
    }

    const farmId = normalizeFarmId(this.farmId);
    if (!farmId) {
      this.errorMessage.set('Farm ID is invalid.');
      return;
    }
    const input: SaveChunkActionEntryInput = {
      farmId,
      chunkId: context.chunk.id,
      actionCode,
      entryDate: getTodayDate(),
      itemId,
      quantity: itemId ? quantity : null,
      plantationId: harvestPlantation?.id ?? null,
      cropName: harvestPlantation?.plant_name ?? null,
      gradeName: this.actionNeedsHarvestDetails() ? value.gradeName.trim() : null,
      totalBoxes: this.actionNeedsHarvestDetails() ? value.totalBoxes : null,
      weightKg: this.actionNeedsHarvestDetails() ? value.weightKg : null,
    };

    this.busy.set(true);
    try {
      const savedEntry = await this.workspaceService.saveChunkActionEntry(input);
      this.chunkActionEntries.update((entries) =>
        [savedEntry, ...entries.filter((entry) => entry.id !== savedEntry.id)]
          .sort((a, b) =>
            b.entryDate.localeCompare(a.entryDate) ||
            b.createdAt.localeCompare(a.createdAt),
          ),
      );
      if (savedEntry.materialCost > 0) {
        this.applyGodownInputCost([{
          chunkId: savedEntry.chunkId,
          totalCost: savedEntry.materialCost,
        }]);
      }
      this.closeChunkActionForm(true);
      this.notifications.success(`${context.action.label} recorded for ${context.chunk.plot_code}.`);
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
    this.setPlantingMaterialValidators(!plantation);
    this.plantationForm.reset({
      expectedYieldType: plantation?.expected_yield_type ?? 'FRUIT',
      expectedYieldQty: plantation?.expected_yield_qty ?? null,
      expectedYieldUnit: plantation?.expected_yield_unit ?? 'kg',
      materialItemId: '',
      materialQuantity: null,
    });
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
    this.plantationMaterialsError.set('');
    this.setPlantingMaterialValidators(false);
    this.plantationForm.reset({
      expectedYieldType: 'FRUIT',
      expectedYieldQty: null,
      expectedYieldUnit: 'kg',
      materialItemId: '',
      materialQuantity: null,
    });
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
    let plantCategory = editingPlantation?.plant_category ?? null;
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

  private async loadWorkspace(): Promise<void> {
    const farmId = normalizeFarmId(this.farmId);
    if (!farmId) {
      this.redirectInvalidFarmId();
      return;
    }
    this.farmId = farmId;
    const requestId = ++this.workspaceRequestId;
    this.loading.set(true);
    this.errorMessage.set('');
    this.chunkInputCosts.set([]);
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
    } catch (error) {
      if (requestId !== this.workspaceRequestId) {
        return;
      }
      this.farm.set(null);
      this.role.set(null);
      this.errorMessage.set(error instanceof Error ? error.message : 'Could not load this farm workspace.');
    } finally {
      if (requestId === this.workspaceRequestId) {
        this.loading.set(false);
      }
    }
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
    this.farmId = '';
    this.authState.setActiveFarmId('');
    this.farm.set(null);
    this.role.set(null);
    this.loading.set(false);
    this.errorMessage.set('');
    void this.router.navigate(['/farms', 'managed'], { replaceUrl: true });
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
    const role = currentUserRoles.includes('SUPERVISOR')
      ? 'SUPERVISOR'
      : currentUserRoles.includes('OWNER')
        ? 'OWNER'
        : 'WORKER';
    this.role.set(role);
    const section = this.router.url.split(/[?#]/, 1)[0].split('/').filter(Boolean)[2];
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