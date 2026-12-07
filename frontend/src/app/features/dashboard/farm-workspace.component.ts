import { Component, computed, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AuthStateService } from '../../core/auth/auth-state.service';
import { NotificationService } from '../../core/notifications/notification.service';
import { Fertilizer, Farm, Plot } from '../../shared/models/domain.models';
import { formatDateForDisplay } from '../../shared/utils/local-date.util';
import { SmartTitleCasePipe } from '../../shared/pipes/smart-title-case.pipe';
import { normalizeFarmId } from '../../shared/utils/farm-id.util';
import {
  ChunkPlantation,
  FarmWorkspaceService,
  PlantationInput,
} from './farm-workspace.service';

type WorkspaceRole = 'OWNER' | 'SUPERVISOR' | 'WORKER';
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

  public readonly farm = signal<Awaited<ReturnType<FarmWorkspaceService['getMasterData']>>['farm'] | null>(null);
  public readonly role = signal<WorkspaceRole | null>(null);
  public readonly chunks = signal<Awaited<ReturnType<FarmWorkspaceService['getMasterData']>>['chunks']>([]);
  public readonly fertilizers = signal<Awaited<ReturnType<FarmWorkspaceService['getMasterData']>>['fertilizers']>([]);
  public readonly members = signal<Awaited<ReturnType<FarmWorkspaceService['getMasterData']>>['members']>([]);
  public readonly plantations = signal<ChunkPlantation[]>([]);
  public readonly loading = signal(true);
  public readonly busy = signal(false);
  public readonly chunkStatusChangingId = signal<string | null>(null);
  public readonly chunkStatusTargetDisabled = signal<boolean | null>(null);
  public readonly errorMessage = signal('');
  public readonly chunkCodes = signal('');
  public readonly fertilizerName = signal('');
  public readonly fertilizerUnit = signal('kg');
  public readonly plantationChunkId = signal('');
  public readonly editingPlantation = signal<ChunkPlantation | null>(null);
  public readonly farmSwitcherOpen = signal(false);
  public readonly switchableFarms = computed<Farm[]>(() => {
    const user = this.authState.user();
    return [...new Map(
      [...(user?.ownedFarms ?? []), ...(user?.managedFarms ?? [])].map((farm) => [farm.id, farm]),
    ).values()];
  });
  public readonly activeChunks = computed(() => this.chunks().filter((chunk) => chunk.is_active));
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
    plantName: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.maxLength(100)] }),
    plantCategory: new FormControl<'TREE' | 'PLANT' | 'CROP' | 'HERB'>('TREE', { nonNullable: true }),
    plantCount: new FormControl(0, { nonNullable: true, validators: [Validators.required, Validators.min(0)] }),
    expectedYieldType: new FormControl<
      'FRUIT' | 'GRAIN' | 'FLOWER' | 'VEGETABLE' | 'TIMBER' | 'OTHER'
    >('FRUIT', { nonNullable: true }),
    expectedYieldQty: new FormControl(0, { nonNullable: true, validators: [Validators.required, Validators.min(0)] }),
    expectedYieldUnit: new FormControl('kg', { nonNullable: true, validators: [Validators.required, Validators.maxLength(20)] }),
    plantedDate: new FormControl('', { nonNullable: true }),
  });

  private farmId = '';
  private workspaceRequestId = 0;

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

  public toggleFarmSwitcher(): void {
    this.farmSwitcherOpen.update((open) => !open);
  }

  public closeFarmSwitcher(): void {
    this.farmSwitcherOpen.set(false);
  }

  public navigateToDashboard(): void {
    void this.router.navigate(['/farms', 'managed']);
  }

  public plantationsFor(chunkId: string): ChunkPlantation[] {
    return this.plantations().filter((plantation) => plantation.chunk_id === chunkId);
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
      await this.workspaceService.addChunks(this.requireValidFarmId(), chunkCodes);
      this.chunkCodes.set('');
      await this.loadWorkspace();
      this.notifications.success(`${chunkCodes.length} chunk${chunkCodes.length === 1 ? '' : 's'} added.`);
    } catch (error) {
      this.errorMessage.set(error instanceof Error ? error.message : 'Could not add chunks.');
    } finally {
      this.busy.set(false);
    }
  }

  public openPlantationForm(chunkId: string, plantation?: ChunkPlantation): void {
    if (this.chunks().some((chunk) => chunk.id === chunkId && chunk.isDisabled)) {
      return;
    }
    this.clearMessages();
    this.plantationChunkId.set(chunkId);
    this.editingPlantation.set(plantation ?? null);
    this.plantationForm.reset({
      plantName: plantation?.plant_name ?? '',
      plantCategory: plantation?.plant_category ?? 'TREE',
      plantCount: plantation?.plant_count ?? 0,
      expectedYieldType: plantation?.expected_yield_type ?? 'FRUIT',
      expectedYieldQty: plantation?.expected_yield_qty ?? 0,
      expectedYieldUnit: plantation?.expected_yield_unit ?? 'kg',
      plantedDate: plantation?.planted_date ?? '',
    });
  }

  public closePlantationForm(): void {
    this.plantationChunkId.set('');
    this.editingPlantation.set(null);
    this.plantationForm.reset({
      plantName: '',
      plantCategory: 'TREE',
      plantCount: 0,
      expectedYieldType: 'FRUIT',
      expectedYieldQty: 0,
      expectedYieldUnit: 'kg',
      plantedDate: '',
    });
  }

  public async toggleChunkStatus(chunk: Plot, isDisabled: boolean): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.clearMessages();
    const previousChunks = this.chunks();
    this.chunks.update((chunks) =>
      chunks.map((current) =>
        current.id === chunk.id ? { ...current, isDisabled } : current,
      ),
    );
    this.chunkStatusChangingId.set(chunk.id);
    this.chunkStatusTargetDisabled.set(isDisabled);
    this.busy.set(true);
    try {
      await this.workspaceService.toggleChunkStatus(chunk.id, isDisabled);
      this.notifications.success(isDisabled ? 'Chunk disabled.' : 'Chunk enabled.');
    } catch (error) {
      this.chunks.set(previousChunks);
      this.errorMessage.set(error instanceof Error ? error.message : 'Could not update this chunk.');
    } finally {
      this.chunkStatusChangingId.set(null);
      this.chunkStatusTargetDisabled.set(null);
      this.busy.set(false);
    }
  }

  public async savePlantation(): Promise<void> {
    this.clearMessages();
    if (!this.plantationChunkId() || this.plantationForm.invalid) {
      this.plantationForm.markAllAsTouched();
      return;
    }
    const value = this.plantationForm.getRawValue();
    const input: PlantationInput = {
      chunkId: this.plantationChunkId(),
      plantName: value.plantName.trim(),
      plantCategory: value.plantCategory,
      plantCount: value.plantCount,
      expectedYieldType: value.expectedYieldType,
      expectedYieldQty: value.expectedYieldQty,
      expectedYieldUnit: value.expectedYieldUnit.trim(),
      plantedDate: value.plantedDate || null,
    };
    this.busy.set(true);
    try {
      const editingPlantation = this.editingPlantation();
      if (editingPlantation) {
        await this.workspaceService.updatePlantation(this.requireValidFarmId(), editingPlantation.id, input);
      } else {
        await this.workspaceService.addPlantation(this.requireValidFarmId(), input);
      }
      this.closePlantationForm();
      await this.loadWorkspace();
      this.notifications.success('Plantation saved.');
    } catch (error) {
      this.errorMessage.set(error instanceof Error ? error.message : 'Could not save this plantation.');
    } finally {
      this.busy.set(false);
    }
  }

  public async addFertilizer(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    this.clearMessages();
    const name = this.fertilizerName().trim();
    if (!name) {
      this.errorMessage.set('Enter a fertilizer name.');
      return;
    }
    this.busy.set(true);
    try {
      await this.workspaceService.addFertilizer(this.requireValidFarmId(), name, this.fertilizerUnit());
      this.fertilizerName.set('');
      await this.loadWorkspace();
      this.notifications.success('Fertilizer added.');
    } catch (error) {
      this.errorMessage.set(error instanceof Error ? error.message : 'Could not add this fertilizer.');
    } finally {
      this.busy.set(false);
    }
  }

  public async setFertilizerActive(
    fertilizer: Fertilizer,
    isActive: boolean,
  ): Promise<void> {
    this.clearMessages();
    const previousFertilizers = this.fertilizers();
    this.fertilizers.update((fertilizers) =>
      fertilizers.map((current) =>
        current.id === fertilizer.id ? { ...current, is_active: isActive } : current,
      ),
    );
    this.busy.set(true);
    try {
      await this.workspaceService.setFertilizerActive(this.requireValidFarmId(), fertilizer.id, isActive);
      await this.loadWorkspace();
      this.notifications.success(isActive ? 'Fertilizer activated.' : 'Fertilizer deactivated.');
    } catch (error) {
      this.fertilizers.set(previousFertilizers);
      this.errorMessage.set(error instanceof Error ? error.message : 'Could not update this fertilizer.');
    } finally {
      this.busy.set(false);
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
    try {
      const [masterData, plantations] = await Promise.all([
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
      ]);
      if (requestId !== this.workspaceRequestId) {
        return;
      }
      this.applyMasterData(masterData);
      this.plantations.set(plantations);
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
  }

  private parseChunkCodes(raw: string): string[] | null {
    const input = raw.trim().toUpperCase();
    if (!input) {
      this.errorMessage.set('Enter one or more chunk codes.');
      return null;
    }
    const range = /^([A-Z]+)(\d+)\s+TO\s+([A-Z]+)(\d+)$/.exec(input);
    let codes: string[];
    if (range) {
      if (range[1] !== range[3]) {
        this.errorMessage.set('Chunk range prefixes must match, such as C1 to C10.');
        return null;
      }
      const start = Number(range[2]);
      const end = Number(range[4]);
      if (end < start || end - start >= 200) {
        this.errorMessage.set('Use an ascending chunk range of no more than 200 chunks.');
        return null;
      }
      const width = Math.max(range[2].length, range[4].length);
      codes = Array.from({ length: end - start + 1 }, (_, index) =>
        `${range[1]}${String(start + index).padStart(width, '0')}`,
      );
    } else {
      codes = [...new Set(input.split(',').map((code) => code.trim()).filter(Boolean))];
      if (codes.some((code) => !/^[A-Z]+\d+$/.test(code))) {
        this.errorMessage.set('Use chunk codes like C1, C2 or a range like C1 to C10.');
        return null;
      }
    }
    if (codes.length > 200) {
      this.errorMessage.set('Add no more than 200 chunks at a time.');
      return null;
    }
    return codes;
  }

  private clearMessages(): void {
    this.errorMessage.set('');
  }
}
