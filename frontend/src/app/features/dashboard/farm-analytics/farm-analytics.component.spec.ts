import { TestBed } from '@angular/core/testing';
import { ReportService } from '../../reports/report/report.service';
import { ExportDispatch, ExportDispatchService, HarvestBatch } from '../export-dispatch/export-dispatch.service';
import { ChunkPlantation } from '../../farm-workspace/shell/farm-workspace.service';
import { FarmWorkersService } from '../farm-workers/farm-workers.service';
import { FarmAnalyticsComponent } from './farm-analytics.component';
import { FarmsDataService } from '../../farms/data-access/farms-data.service';
import { NotificationService } from '../../../core/notifications/notification.service';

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
        { provide: ReportService, useValue: { getFarmReport: vi.fn().mockResolvedValue({ dailyEntries: [] }) } },
        { provide: FarmWorkersService, useValue: { getAttendanceRange: vi.fn().mockResolvedValue([]) } },
        { provide: FarmsDataService, useValue: { getFarmInvitations: vi.fn(), revokeInvitation: vi.fn() } },
        { provide: NotificationService, useValue: { success: vi.fn(), error: vi.fn() } },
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
    fixture.componentRef.setInput('fertilizers', [
      {
        id: 'fertilizer-1',
        farm_id: 'farm-1',
        name: 'Urea',
        default_unit: 'kg',
        totalQuantity: 50,
        usedQuantity: 15,
        remainingQuantity: 35,
        is_active: true,
      },
      {
        id: 'fertilizer-2',
        farm_id: 'farm-1',
        name: 'Low Stock',
        default_unit: 'kg',
        totalQuantity: 100,
        usedQuantity: 82,
        remainingQuantity: 18,
        is_active: true,
      },
      {
        id: 'fertilizer-3',
        farm_id: 'farm-1',
        name: 'Untracked',
        default_unit: 'kg',
        totalQuantity: 0,
        usedQuantity: 0,
        remainingQuantity: 0,
        is_active: true,
      },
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

    component['dispatches'].set([
      dispatch('dispatch-1', [{
        crop_name: 'dragon',
        boxes_sold: 1,
        weight_kg: 12,
        rate_per_kg: 280,
        line_amount: 3360,
      }]),
      dispatch('dispatch-2', [{
        crop_name: 'DRAGON',
        boxes_sold: 2,
        weight_kg: 10,
        rate_per_kg: 320,
        line_amount: 3200,
      }]),
    ]);
    component['dailyEntries'].set([
      reportEntry('Urea', 'kg', 12, 'C1'),
      reportEntry('urea', 'kg', 33, 'F3'),
      reportEntry('Urea', 'kg', null, 'C1'),
      reportEntry('Gypsum', 'kg', null, 'C3'),
      reportEntry('Gypsum', 'kg', null, 'C4'),
    ]);
    component['attendanceRecords'].set([
      { id: 'attendance-1', workerId: 'worker-1', date: '2026-12-01', status: 'PRESENT', wageEarned: 500 },
      { id: 'attendance-2', workerId: 'worker-2', date: '2026-12-02', status: 'HALF_DAY', wageEarned: 250 },
    ]);

    expect(component['totalRevenue']()).toBe(6560);
    expect(component['labourExpense']()).toBe(750);
    expect(component['netMargin']()).toBe(5810);
    expect(component['labourShare']()).toBeCloseTo((750 / 6560) * 100);
    expect(component['revenueLabourChartData']().datasets.map((dataset) =>
      (dataset.data as number[]).reduce((total, value) => total + value, 0),
    )).toEqual([6560, 750]);
    expect(component['fertilizerConsumption']()).toEqual(expect.arrayContaining([expect.objectContaining({
      name: 'Urea',
      unit: 'kg',
      quantity: 45,
      entriesCount: 3,
      chunks: ['C1', 'F3'],
      recordedEntries: 2,
      unrecordedEntries: 1,
    })]));
    expect(component['fertilizerConsumptionChartData']().datasets[0].data).toEqual([45, 2]);
    expect(component['fertilizerConsumptionChartOptions']().indexAxis).toBe('y');
    expect(component['fertilizerConsumptionChartHeight']()).toBe(180);
    expect(component['fertilizerInventory']()).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: 'fertilizer-1',
        name: 'Urea',
        total: 50,
        used: 15,
        remaining: 35,
        remainingPercent: 70,
        usedPercent: 30,
        lowStock: false,
      }),
      expect.objectContaining({
        id: 'fertilizer-2',
        remainingPercent: 18,
        lowStock: true,
      }),
    ]));
    expect(component['fertilizerInventory']()).toHaveLength(2);
    expect(component['cropSellingRates']()).toEqual([expect.objectContaining({
      name: 'Dragon',
      boxes: 3,
      weightKg: 22,
      totalAmount: 6560,
      averageRate: 6560 / 22,
      minRate: 280,
      maxRate: 320,
    })]);
    expect(component['cropSellingRateChartData']().datasets[0].data[0]).toBeCloseTo(6560 / 22);
    expect(component['cropSellingRateChartOptions']().indexAxis).toBe('y');
    expect(component['buyerSummary']()).toEqual([
      expect.objectContaining({ name: 'Buyer', collected: 6560, due: 0 }),
    ]);

    fixture.destroy();
  });
});

function dispatch(id: string, items: Array<{
  crop_name: string;
  boxes_sold: number;
  weight_kg: number;
  rate_per_kg: number;
  line_amount: number;
}>): ExportDispatch {
  const totalAmount = items.reduce((total, item) => total + item.line_amount, 0);
  return {
    id,
    farm_id: 'farm-1',
    buyer_id: null,
    dispatch_date: '2026-12-01',
    company_name: 'Buyer',
    location: 'Durg',
    contact_person: 'Buyer Person',
    contact_mobile: null,
    total_boxes: items.reduce((total, item) => total + item.boxes_sold, 0),
    total_weight_kg: items.reduce((total, item) => total + item.weight_kg, 0),
    total_amount: totalAmount,
    amount_received: totalAmount,
    payment_status: 'PAID',
    notes: null,
    created_by: null,
    created_at: '2026-12-01T10:00:00Z',
    items: items.map((item, index) => ({
      id: `${id}-${index}`,
      dispatch_id: id,
      harvest_batch_id: null,
      chunk_id: null,
      ...item,
      grade_name: 'Grade A',
      quantity: item.weight_kg,
      unit: 'kg',
      rate_per_unit: item.rate_per_kg,
      chunk_code: 'C1',
    })),
  };
}

function reportEntry(
  fertilizer_name: string,
  unit: string,
  quantity: number | null,
  chunk_code: string,
) {
  return {
    id: `${fertilizer_name}-${chunk_code}-${quantity}`,
    entry_date: '2026-12-01',
    chunk_code,
    fertilizer_name,
    unit,
    quantity,
    entered_by: 'Supervisor',
  };
}

function plantation(name: string, quantity: number, unit: string): ChunkPlantation {
  return {
    id: name,
    chunk_id: 'chunk-1',
    farm_id: 'farm-1',
    plant_name: `${name} Sapling`,
    output_name: name,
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
    quantity: weightKg,
    remaining_quantity: weightKg,
    unit: 'kg',
    notes: null,
    created_by: null,
    created_at: '2026-12-01T10:00:00Z',
    chunk_code: 'C1',
    plantation_name: crop,
  };
}
