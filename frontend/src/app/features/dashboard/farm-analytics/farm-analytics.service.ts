import { Injectable, inject, signal } from '@angular/core';
import { formatLocalDate } from '../../../shared/utils/local-date.util';
import { ExportDispatchService } from '../export-dispatch/export-dispatch.service';
import { FarmWorkersService } from '../farm-workers/farm-workers.service';
import { FarmWorkspaceService } from '../../farm-workspace/shell/farm-workspace.service';
import { ReportService } from '../../reports/report/report.service';

interface AnalyticsAvailability {
  ready: boolean;
  hasData: boolean;
}

@Injectable({ providedIn: 'root' })
export class FarmAnalyticsAvailabilityService {
  private readonly exportService = inject(ExportDispatchService);
  private readonly workersService = inject(FarmWorkersService);
  private readonly workspaceService = inject(FarmWorkspaceService);
  private readonly reportService = inject(ReportService);
  private readonly availability = signal<Record<string, AnalyticsAvailability>>({});
  private readonly requests = new Map<string, Promise<boolean>>();

  hasData(farmId: string): boolean {
    return this.availability()[farmId]?.hasData ?? false;
  }

  isReady(farmId: string): boolean {
    return this.availability()[farmId]?.ready ?? false;
  }

  refresh(farmId: string, force = false): Promise<boolean> {
    const current = this.availability()[farmId];
    if (!force && current?.ready) {
      return Promise.resolve(current.hasData);
    }
    const existing = this.requests.get(farmId);
    if (existing) {
      return existing;
    }

    this.availability.update((states) => ({
      ...states,
      [farmId]: { ready: false, hasData: current?.hasData ?? false },
    }));
    const request = this.loadAvailability(farmId);
    this.requests.set(farmId, request);
    const clearRequest = (): void => {
      if (this.requests.get(farmId) === request) {
        this.requests.delete(farmId);
      }
    };
    void request.then(clearRequest, clearRequest);
    return request;
  }

  private async loadAvailability(farmId: string): Promise<boolean> {
    const today = formatLocalDate(new Date());
    const [masterData, plantations, harvestBatches, dispatches, report, workerActivity] =
      await Promise.all([
        this.workspaceService.getMasterData(farmId),
        this.workspaceService.getPlantations(farmId),
        this.exportService.getHarvestBatches(farmId),
        this.exportService.getExportDispatches(farmId),
        this.reportService.getFarmReport(farmId, '1970-01-01', today, null),
        this.workersService.hasRecordedActivity(farmId),
      ]).catch((error: unknown) => {
        this.availability.update((states) => ({
          ...states,
          [farmId]: { ready: false, hasData: false },
        }));
        throw error;
      });

    const activeChunkIds = new Set(
      (masterData?.chunks ?? [])
        .filter((chunk) => chunk.is_active && !chunk.isDisabled)
        .map((chunk) => chunk.id),
    );
    const hasFertilizerStock = (masterData?.fertilizers ?? []).some((fertilizer) =>
      Number(fertilizer.totalQuantity ?? 0) > 0,
    );
    const hasActivePlantationData = (plantations ?? []).some((plantation) =>
      activeChunkIds.has(plantation.chunk_id) &&
      (
        plantation.plant_count > 0 ||
        plantation.expected_yield_qty > 0 ||
        plantation.planted_date !== null
      ),
    );
    const hasData =
      hasFertilizerStock ||
      (harvestBatches?.length ?? 0) > 0 ||
      (dispatches?.length ?? 0) > 0 ||
      (report?.dailyEntries?.length ?? 0) > 0 ||
      workerActivity ||
      hasActivePlantationData;

    this.availability.update((states) => ({
      ...states,
      [farmId]: { ready: true, hasData },
    }));
    return hasData;
  }
}
