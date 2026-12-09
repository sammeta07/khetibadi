import { CommonModule } from '@angular/common';
import { Component, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, ParamMap, Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { combineLatest, map, Observable, of } from 'rxjs';
import { FarmWorkspaceComponent } from './farm-workspace.component';
import { DailyEntryComponent } from '../daily-entry/daily-entry.component';
import { ReportComponent } from '../reports/report.component';
import { ExportDispatchComponent } from './export-dispatch.component';
import { FarmAnalyticsComponent } from './farm-analytics.component';
import { FarmWorkersComponent } from './farm-workers.component';
import { EmptyStateComponent } from '../../shared/components/empty-state.component';
import { SkeletonLoaderComponent } from '../../shared/components/skeleton-loader.component';
import { ConfirmDialogComponent } from '../../shared/dialogs/confirm-dialog.component';
import { DigitsOnlyDirective } from '../../shared/directives/digits-only.directive';
import { NormalizeTextDirective } from '../../shared/directives/normalize-text.directive';
import { SmartTitleCasePipe } from '../../shared/pipes/smart-title-case.pipe';
import { ChunkPlantation } from './farm-workspace.service';
import { Fertilizer } from '../../shared/models/domain.models';
import { normalizeFarmId } from '../../shared/utils/farm-id.util';

type WorkspaceTab = 'entry' | 'chunks' | 'fertilizers' | 'godown' | 'reports' | 'exports' | 'workers' | 'analytics';

@Component({
  selector: 'app-farm-workspace-tab',
  standalone: true,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    RouterLink,
    DailyEntryComponent,
    ReportComponent,
    ExportDispatchComponent,
    FarmAnalyticsComponent,
    FarmWorkersComponent,
    EmptyStateComponent,
    SkeletonLoaderComponent,
    ConfirmDialogComponent,
    DigitsOnlyDirective,
    NormalizeTextDirective,
    SmartTitleCasePipe,
  ],
  templateUrl: './farm-workspace-tab.component.html',
  styleUrl: './farm-workspace.component.scss',
})
export class FarmWorkspaceTabComponent implements OnInit {
  private readonly workspace = inject(FarmWorkspaceComponent);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  readonly activeTab = signal(this.route.snapshot.data['workspaceTab'] as WorkspaceTab);
  readonly farmId = signal(
    normalizeFarmId(
      this.route.snapshot.paramMap.get('farmId') ??
      this.route.parent?.snapshot.paramMap.get('farmId'),
    ) ?? '',
  );
  readonly farm = this.workspace.farm;
  readonly role = this.workspace.role;
  readonly chunks = this.workspace.chunks;
  readonly fertilizers = this.workspace.fertilizers;
  readonly members = this.workspace.members;
  readonly plantations = this.workspace.plantations;
  readonly loading = this.workspace.loading;
  readonly busy = this.workspace.busy;
  readonly chunkStatusChangingIds = this.workspace.chunkStatusChangingIds;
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
  readonly plantationMaterials = this.workspace.plantationMaterials;
  readonly plantationForm = this.workspace.plantationForm;
  readonly activeChunks = this.workspace.activeChunks;
  readonly activeSupervisorCount = this.workspace.activeSupervisorCount;
  readonly totalPlants = this.workspace.totalPlants;
  readonly expectedYieldSummary = this.workspace.expectedYieldSummary;
  readonly selectedChunkCode = this.workspace.selectedChunkCode;
  readonly plantationToDelete = signal<ChunkPlantation | null>(null);

  ngOnInit(): void {
    const parentParamMap: Observable<ParamMap | null> = this.route.parent?.paramMap ?? of(null);
    combineLatest([
      this.route.paramMap.pipe(map((params) => params.get('farmId'))),
      parentParamMap.pipe(map((params) => params?.get('farmId') ?? null)),
    ])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(([routeFarmId, parentFarmId]) => {
        const farmId = normalizeFarmId(routeFarmId) ?? normalizeFarmId(parentFarmId);
        if (!farmId) {
          this.farmId.set('');
          void this.router.navigate(['/farms', 'managed'], { replaceUrl: true });
          return;
        }
        this.farmId.set(farmId);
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
  toggleChunkStatus = (chunk: Parameters<FarmWorkspaceComponent['toggleChunkStatus']>[0], isDisabled: boolean): Promise<void> =>
    this.workspace.toggleChunkStatus(chunk, isDisabled);
  toggleChunkFromCheckbox = (
    chunk: Parameters<FarmWorkspaceComponent['toggleChunkStatus']>[0],
    event: Event,
  ): Promise<void> =>
    this.toggleChunkStatus(chunk, !(event.target as HTMLInputElement).checked);
  openPlantationForm = (chunkId: string, plantation?: ChunkPlantation): void =>
    this.workspace.openPlantationForm(chunkId, plantation);
  requestPlantationDelete = (plantation: ChunkPlantation): void => this.plantationToDelete.set(plantation);
  cancelPlantationDelete = (): void => this.plantationToDelete.set(null);
  confirmPlantationDelete = (plantation: ChunkPlantation): void => {
    this.plantationToDelete.set(null);
    void this.workspace.deletePlantation(plantation);
  };
  closePlantationForm = (): void => this.workspace.closePlantationForm();
  savePlantation = (): Promise<void> => this.workspace.savePlantation();
  addFertilizer = (event: SubmitEvent): Promise<void> => this.workspace.addFertilizer(event);
  openFertilizerRestock = (fertilizer: Fertilizer): void => this.workspace.openFertilizerRestock(fertilizer);
  cancelFertilizerRestock = (): void => this.workspace.cancelFertilizerRestock();
  addFertilizerStock = (fertilizer: Fertilizer, event: SubmitEvent): Promise<void> =>
    this.workspace.addFertilizerStock(fertilizer, event);
  formatStockQuantity = (value: number): string => this.workspace.formatStockQuantity(value);
  applyStockConsumption = (items: Array<{ fertilizerId: string; quantity: number }>): void =>
    this.workspace.applyFertilizerConsumption(items);
  applyGodownInputCost = (items: Array<{ chunkId: string; totalCost: number }>): void =>
    this.workspace.applyGodownInputCost(items);
  setFertilizerActive = (fertilizer: Fertilizer, isActive: boolean): Promise<void> =>
    this.workspace.setFertilizerActive(fertilizer, isActive);
  setFertilizerActiveFromCheckbox = (fertilizer: Fertilizer, event: Event): Promise<void> =>
    this.setFertilizerActive(fertilizer, (event.target as HTMLInputElement).checked);
}
