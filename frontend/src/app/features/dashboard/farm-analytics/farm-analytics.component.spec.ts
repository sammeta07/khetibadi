import { TestBed } from '@angular/core/testing';
import { ReportService } from '../../reports/report/report.service';
import { FarmAnalyticsComponent } from './farm-analytics.component';
import { FarmsDataService } from '../../farms/data-access/farms-data.service';
import { NotificationService } from '../../../core/notifications/notification.service';

describe('FarmAnalyticsComponent', () => {
  it('loads the selected chunk current cycle and compares its input and dispatch values', async () => {
    const cycles = [
      {
        id: 'chunk-1-cycle-2',
        chunkId: 'chunk-1',
        cycleNumber: 2,
        startDate: '2026-12-13',
        endDate: '2026-12-18',
        isOngoing: true,
      },
      {
        id: 'chunk-1-cycle-1',
        chunkId: 'chunk-1',
        cycleNumber: 1,
        startDate: '2026-12-01',
        endDate: '2026-12-12',
        isOngoing: false,
      },
    ];
    const cycleInsights = {
      totalInputCost: 1250,
      inputEntryCount: 2,
      dispatchBoxes: 14,
      dispatchValue: 3500,
      inputItems: [{
        itemId: 'item-1',
        itemName: 'Compost',
        category: 'FERTILIZER',
        quantity: 5,
        unit: 'bag',
        totalCost: 800,
      }, {
        itemId: 'item-2',
        itemName: 'NPK',
        category: 'FERTILIZER',
        quantity: 2,
        unit: 'bag',
        totalCost: 300,
      }, {
        itemId: 'item-3',
        itemName: 'Miscellaneous input',
        category: null,
        quantity: 1,
        unit: 'pcs',
        totalCost: 150,
      }],
    };
    const reportService = {
      getChunkCycles: vi.fn().mockResolvedValue(cycles),
      getChunkCycleInsights: vi.fn().mockResolvedValue(cycleInsights),
      getFarmCurrentCycleInsights: vi.fn(),
    };

    await TestBed.configureTestingModule({
      imports: [FarmAnalyticsComponent],
      providers: [
        { provide: ReportService, useValue: reportService },
        { provide: FarmsDataService, useValue: { getFarmInvitations: vi.fn(), revokeInvitation: vi.fn() } },
        { provide: NotificationService, useValue: { success: vi.fn(), error: vi.fn() } },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(FarmAnalyticsComponent);
    fixture.componentRef.setInput('farmId', 'farm-1');
    fixture.componentRef.setInput('chunk', {
      id: 'chunk-1',
      farm_id: 'farm-1',
      plot_code: 'C1',
    });
    fixture.componentRef.setInput('chunks', [
      { id: 'chunk-1', farm_id: 'farm-1', plot_code: 'C1' },
      { id: 'chunk-2', farm_id: 'farm-1', plot_code: 'C2' },
    ]);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const component = fixture.componentInstance;
    expect(component['selectedChunkId']()).toBe('chunk-1');
    expect(component['selectedCycleId']()).toBe('chunk-1-cycle-2');
    expect(reportService.getChunkCycleInsights).toHaveBeenCalledWith(
      'farm-1',
      'chunk-1',
      '2026-12-13',
      '2026-12-18',
      expect.any(Function),
    );
    expect(component['comparisonChartData']().datasets.map((dataset) => dataset.data)).toEqual([
      [1250],
      [3500],
    ]);
    expect(component['netProfit']()).toBe(2250);
    expect(component['inputBreakdownItems']()).toEqual([{
      category: 'Fertilizer',
      totalCost: 1100,
    }, {
      category: 'Uncategorized',
      totalCost: 150,
    }]);
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('2 entries');
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('14 Boxes');
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Input Cost Breakdown');

    fixture.destroy();
  });
});
