import { TestBed } from '@angular/core/testing';
import { ExportDispatchService } from '../export-dispatch/export-dispatch.service';
import { FarmWorkersService } from '../farm-workers/farm-workers.service';
import { FarmWorkspaceService } from '../../farm-workspace/shell/farm-workspace.service';
import { FarmAnalyticsAvailabilityService } from './farm-analytics.service';
import { ReportService } from '../../reports/report/report.service';

describe('FarmAnalyticsAvailabilityService', () => {
  async function createService(options: {
    workerActivity?: boolean;
    fertilizers?: Array<{ totalQuantity: number }> | null;
    plantations?: Array<{
      chunk_id: string;
      plant_count: number;
      expected_yield_qty: number;
      planted_date: string | null;
    }>;
  } = {}) {
    const exportService = {
      getHarvestBatches: vi.fn().mockResolvedValue([]),
      getExportDispatches: vi.fn().mockResolvedValue([]),
    };
    const workersService = {
      hasRecordedActivity: vi.fn().mockResolvedValue(options.workerActivity ?? false),
    };
    const workspaceService = {
      getMasterData: vi.fn().mockResolvedValue({
        chunks: [{ id: 'chunk-1', is_active: true, isDisabled: false }],
        fertilizers: options.fertilizers,
      }),
      getPlantations: vi.fn().mockResolvedValue(options.plantations ?? []),
    };
    const reportService = {
      getFarmReport: vi.fn().mockResolvedValue({ dailyEntries: [] }),
    };

    await TestBed.configureTestingModule({
      providers: [
        FarmAnalyticsAvailabilityService,
        { provide: ExportDispatchService, useValue: exportService },
        { provide: FarmWorkersService, useValue: workersService },
        { provide: FarmWorkspaceService, useValue: workspaceService },
        { provide: ReportService, useValue: reportService },
      ],
    }).compileComponents();

    return {
      service: TestBed.inject(FarmAnalyticsAvailabilityService),
      exportService,
      workersService,
    };
  }

  it('keeps Analytics unavailable for a farm with no chartable activity', async () => {
    const { service } = await createService();

    await expect(service.refresh('24')).resolves.toBe(false);
    expect(service.isReady('24')).toBe(true);
    expect(service.hasData('24')).toBe(false);
  });

  it('counts historical worker activity and active plantations as Analytics data', async () => {
    const { service, workersService } = await createService({
      workerActivity: true,
      plantations: [{
        chunk_id: 'chunk-1',
        plant_count: 0,
        expected_yield_qty: 0,
        planted_date: null,
      }],
    });

    await expect(service.refresh('24')).resolves.toBe(true);
    expect(workersService.hasRecordedActivity).toHaveBeenCalledWith('24');
    expect(service.hasData('24')).toBe(true);
  });

  it('ignores plantations attached to inactive chunks', async () => {
    const { service } = await createService({
      plantations: [{
        chunk_id: 'inactive-chunk',
        plant_count: 12,
        expected_yield_qty: 40,
        planted_date: '2025-01-01',
      }],
    });

    await expect(service.refresh('24')).resolves.toBe(false);
  });

  it('handles an empty fertilizer array without marking an empty farm as chartable', async () => {
    const { service } = await createService({ fertilizers: null });
    await expect(service.refresh('24')).resolves.toBe(false);
  });

  it('recognizes tracked fertilizer stock as chartable data', async () => {
    const stocked = await createService({ fertilizers: [{ totalQuantity: 50 }] });
    await expect(stocked.service.refresh('25')).resolves.toBe(true);
  });
});
