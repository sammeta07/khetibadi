import { CommonModule } from '@angular/common';
import { Component, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { combineLatest, map } from 'rxjs';
import { FarmWorkspaceComponent } from './farm-workspace.component';
import { ReportComponent } from '../reports/report.component';
import { ExportDispatchComponent } from './export-dispatch.component';
import { FarmAnalyticsComponent } from './farm-analytics.component';
import { FarmWorkersComponent } from './farm-workers.component';
import { EmptyStateComponent } from '../../shared/components/empty-state.component';
import { SkeletonLoaderComponent } from '../../shared/components/skeleton-loader.component';
import { ConfirmDialogComponent } from '../../shared/dialogs/confirm-dialog.component';
import { NormalizeTextDirective } from '../../shared/directives/normalize-text.directive';
import { SmartTitleCasePipe } from '../../shared/pipes/smart-title-case.pipe';
import { ChunkAction, Fertilizer, Plot } from '../../shared/models/domain.models';
import { ChunkPlantation } from './farm-workspace.service';
import { GodownItem } from '../farm-workspace/godown/godown.service';
import { normalizeFarmId } from '../../shared/utils/farm-id.util';

type WorkspaceTab = 'entry' | 'chunks' | 'reports' | 'exports' | 'workers' | 'analytics';

@Component({
  selector: 'app-farm-workspace-tab',
  standalone: true,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    ReportComponent,
    ExportDispatchComponent,
    FarmAnalyticsComponent,
    FarmWorkersComponent,
    EmptyStateComponent,
    SkeletonLoaderComponent,
    ConfirmDialogComponent,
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
      this.route.snapshot.pathFromRoot
        .map((route) => route.paramMap.get('farmId'))
        .find((farmId) => farmId !== null),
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
  readonly plantationMaterialsLoading = this.workspace.plantationMaterialsLoading;
  readonly plantationMaterialsError = this.workspace.plantationMaterialsError;
  readonly plantationForm = this.workspace.plantationForm;
  readonly activeChunkAction = this.workspace.activeChunkAction;
  readonly chunkActionForm = this.workspace.chunkActionForm;
  readonly chunkActionMaterials = this.workspace.chunkActionMaterials;
  readonly chunkActionMaterialsLoading = this.workspace.chunkActionMaterialsLoading;
  readonly chunkActionMaterialsError = this.workspace.chunkActionMaterialsError;
  readonly activeChunks = this.workspace.activeChunks;
  readonly activeSupervisorCount = this.workspace.activeSupervisorCount;
  readonly totalPlants = this.workspace.totalPlants;
  readonly expectedYieldSummary = this.workspace.expectedYieldSummary;
  readonly selectedChunkCode = this.workspace.selectedChunkCode;

  protected plantationLabel(plantation: ChunkPlantation): string {
    return plantation.plant_name;
  }
  readonly plantationToDelete = signal<ChunkPlantation | null>(null);
  readonly viewingPlantationsChunk = signal<Plot | null>(null);
  readonly viewingChunkAction = signal<{ chunk: Plot; action: ChunkAction } | null>(null);

  ngOnInit(): void {
    combineLatest(this.route.pathFromRoot.map((route) => route.paramMap))
      .pipe(
        map((paramMaps) =>
          paramMaps.map((params) => params.get('farmId')).find((farmId) => farmId !== null) ?? null,
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((routeFarmId) => {
        const farmId = normalizeFarmId(routeFarmId);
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
  openPlantationDetails = (chunk: Plot): void => this.viewingPlantationsChunk.set(chunk);
  closePlantationDetails = (): void => this.viewingPlantationsChunk.set(null);
  openChunkActionDetails = (chunk: Plot, action: ChunkAction): void =>
    this.viewingChunkAction.set({ chunk, action });
  closeChunkActionDetails = (): void => this.viewingChunkAction.set(null);
  handleChunkAction = (chunk: Plot, action: ChunkAction): void =>
    this.workspace.handleChunkAction(chunk, action);
  actionUsesInventory = (): boolean => this.workspace.actionUsesInventory();
  actionRequiresInventory = (): boolean => this.workspace.actionRequiresInventory();
  actionNeedsIrrigationDetails = (): boolean => this.workspace.actionNeedsIrrigationDetails();
  actionNeedsHarvestDetails = (): boolean => this.workspace.actionNeedsHarvestDetails();
  actionNeedsWorkNotes = (): boolean => this.workspace.actionNeedsWorkNotes();
  hasAvailableChunkActionMaterials = (): boolean =>
    this.workspace.hasAvailableChunkActionMaterials();
  chunkActionMaterialHasStock = (item: GodownItem): boolean =>
    this.workspace.chunkActionMaterialHasStock(item);
  chunkActionMaterialLabel = (item: GodownItem): string =>
    this.workspace.chunkActionMaterialLabel(item);
  availableChunkActionMaterialQuantity = (): number | null =>
    this.workspace.availableChunkActionMaterialQuantity();
  chunkActionEntriesFor = (chunkId: string, actionCode: ChunkAction['code']) =>
    this.workspace.chunkActionEntriesFor(chunkId, actionCode);
  latestChunkActionEntry = (chunkId: string) => this.workspace.latestChunkActionEntry(chunkId);
  chunkActionEntrySummary = (entry: Parameters<FarmWorkspaceComponent['chunkActionEntrySummary']>[0]): string =>
    this.workspace.chunkActionEntrySummary(entry);
  openChunkActionForm = (chunk: Plot, action: ChunkAction): void =>
    this.workspace.openChunkActionForm(chunk, action);
  closeChunkActionForm = (): void => this.workspace.closeChunkActionForm();
  onHarvestPlantationChange = (): void => this.workspace.onHarvestPlantationChange();
  saveChunkAction = (): Promise<void> => this.workspace.saveChunkAction();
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
  plantingMaterialLabel = (item: GodownItem & { availableQty: number }): string =>
    this.workspace.plantingMaterialLabel(item);
  availablePlantingMaterialQuantity = (): number | null =>
    this.workspace.availablePlantingMaterialQuantity();
  setFertilizerActive = (fertilizer: Fertilizer, isActive: boolean): Promise<void> =>
    this.workspace.setFertilizerActive(fertilizer, isActive);
  setFertilizerActiveFromCheckbox = (fertilizer: Fertilizer, event: Event): Promise<void> =>
    this.setFertilizerActive(fertilizer, (event.target as HTMLInputElement).checked);
}
