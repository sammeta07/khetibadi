import { TestBed } from '@angular/core/testing';
import { ReportService } from '../reports/report.service';
import { ExportDispatchService, HarvestBatch } from './export-dispatch.service';
import { ChunkPlantation } from './farm-workspace.service';
import { FarmAnalyticsComponent } from './farm-analytics.component';

describe('FarmAnalyticsComponent', () => {
  it('uses only supported grade colors and normalizes expected yield by crop and unit', async () => {
    await TestBed.configureTestingModule({
      imports: [FarmAnalyticsComponent],
      providers: [
        {
          provide: ExportDispatchService,
          useValue: {
            getHarvestBatches: vi.fn(),
            getExportDispatches: vi.fn(),
            getDispatchBuyers: vi.fn(),
          },
        },
        { provide: ReportService, useValue: { getFarmReport: vi.fn() } },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(FarmAnalyticsComponent);
    fixture.componentRef.setInput('farmId', 'farm-1');
    fixture.componentRef.setInput('plantations', [
      plantation(' Jaam ', 2, 'box'),
      plantation('Wheat', 2, 'quintal'),
      plantation('Tree', 1, 'tonne'),
      plantation('Fallback', 3, 'boxes'),
    ]);

    const component = fixture.componentInstance;
    component['selectedRange'].set('ALL');
    component['harvestBatches'].set([
      batch('jaam', 'Grade A', 2, 20),
      batch('Legacy', 'Grade D', 99, 990),
    ]);

    const gradeSummary = component['gradeSummary']();
    expect(gradeSummary.map(({ name, color }) => [name, color])).toEqual([
      ['Grade A', '#16A34A'],
      ['Grade B', '#2563EB'],
      ['Grade C', '#D97706'],
    ]);
    expect(gradeSummary.map(({ boxes }) => boxes)).toEqual([2, 0, 0]);

    const chart = component['yieldChartData']();
    const expected = new Map(
      chart.labels?.map((label, index) => [label, chart.datasets[0].data[index]]),
    );
    const actual = new Map(
      chart.labels?.map((label, index) => [label, chart.datasets[1].data[index]]),
    );
    expect(expected.get('Jaam')).toBe(20);
    expect(actual.get('Jaam')).toBe(20);
    expect(expected.get('Wheat')).toBe(200);
    expect(expected.get('Tree')).toBe(1000);
    expect(expected.get('Fallback')).toBe(36);
    expect(chart.datasets.map((dataset) => dataset.label)).toEqual([
      'Expected Output (kg)',
      'Actual Harvested (kg)',
    ]);
    expect(chart.datasets.map((dataset) => dataset.backgroundColor)).toEqual(['#0284C7', '#16A34A']);
    expect(chart.datasets.every((dataset) => dataset.minBarLength === 4)).toBe(true);

    fixture.destroy();
  });
});

function plantation(name: string, quantity: number, unit: string): ChunkPlantation {
  return {
    id: name,
    chunk_id: 'chunk-1',
    farm_id: 'farm-1',
    plant_name: name,
    plant_category: 'TREE',
    plant_count: 1,
    expected_yield_type: 'FRUIT',
    expected_yield_qty: quantity,
    expected_yield_unit: unit,
    planted_date: null,
    created_by: 'user-1',
  };
}

function batch(crop: string, grade: string, boxes: number, weightKg: number): HarvestBatch {
  return {
    id: crop,
    farm_id: 'farm-1',
    chunk_id: 'chunk-1',
    plantation_id: null,
    crop_name: crop,
    grade_name: grade,
    harvest_date: '2026-12-01',
    total_boxes: boxes,
    remaining_boxes: boxes,
    total_weight_kg: weightKg,
    remaining_weight_kg: weightKg,
    notes: null,
    created_by: null,
    created_at: '2026-12-01T10:00:00Z',
    chunk_code: 'C1',
    plantation_name: crop,
  };
}
