import { TestBed } from '@angular/core/testing';
import { ReportService } from '../../reports/report/report.service';
import { FarmAnalyticsComponent } from './farm-analytics.component';
import { FarmsDataService } from '../../farms/data-access/farms-data.service';
import { NotificationService } from '../../../core/notifications/notification.service';

describe('FarmAnalyticsComponent', () => {
  it('defaults global insights to the current year and supports year and all filters', async () => {
    const currentYear = new Date().getFullYear();
    const globalSummary = {
      totalInputCost: 1250,
      inputEntryCount: 2,
      dispatchBoxes: 14,
      dispatchValue: 3500,
      farmStartYear: currentYear - 2,
      inputCategories: [
        { category: 'FERTILIZER', totalCost: 400 },
        { category: 'PLANTATION', totalCost: 250 },
        { category: 'LABOR', totalCost: 500 },
        { category: 'SPRAY', totalCost: 100 },
      ],
      chunks: [{
        chunkId: 'chunk-1',
        chunkCode: 'C1',
        totalInputCost: 1250,
        dispatchBoxes: 14,
        dispatchValue: 3500,
      }],
    };
    const reportService = {
      getFarmCycleSummary: vi.fn().mockResolvedValue({ insights: globalSummary, stockValue: 900 }),
      getChunkCycles: vi.fn(),
      getChunkCycleInsights: vi.fn(),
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
    fixture.componentRef.setInput('chunks', [
      { id: 'chunk-1', farm_id: 'farm-1', plot_code: 'C1' },
    ]);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(reportService.getFarmCycleSummary).toHaveBeenLastCalledWith(
      'farm-1',
      `${currentYear}-01-01`,
      `${currentYear}-12-31`,
      expect.any(Function),
    );
    const analyticsRoot = fixture.nativeElement as HTMLElement;
    expect(analyticsRoot.querySelector('.analytics-view')?.contains(
      analyticsRoot.querySelector('.insight-period-controls'),
    )).toBe(false);
    expect((fixture.nativeElement as HTMLElement).querySelectorAll('.analytics-card')).toHaveLength(3);
    expect((fixture.nativeElement as HTMLElement).querySelector('.analytics-header')).toBeNull();
    expect((fixture.nativeElement as HTMLElement).querySelectorAll('.global-summary-kpis .analytics-kpi')).toHaveLength(4);
    expect((fixture.nativeElement as HTMLElement).querySelectorAll('.global-summary-kpis .analytics-kpi small')).toHaveLength(0);
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Profit');
    const analyticsCards = (fixture.nativeElement as HTMLElement).querySelectorAll('.analytics-card');
    expect(analyticsCards[analyticsCards.length - 1].querySelector('h3')?.textContent).toBe('Input Cost by Category');
    const categoryBreakdown = (fixture.nativeElement as HTMLElement).querySelector('.global-input-breakdown-card');
    expect(Array.from(categoryBreakdown?.querySelectorAll('.global-input-category-heading span') ?? [])
      .map((category) => category.textContent?.trim()))
      .toEqual(['Seeds & Plantation', 'Fertilizer', 'Labor', 'Other']);
    expect(categoryBreakdown?.textContent).toContain('40%');
    expect(fixture.componentInstance['globalChunkComparisonChartData']().datasets.map((dataset) => dataset.data)).toEqual([
      [1250],
      [3500],
    ]);

    (fixture.nativeElement as HTMLElement)
      .querySelector<HTMLButtonElement>('.insight-year-trigger')!
      .click();
    fixture.detectChanges();
    const yearOptions = (fixture.nativeElement as HTMLElement)
      .querySelectorAll<HTMLButtonElement>('.insight-year-option');
    expect(Array.from(yearOptions).map((option) => Number(option.textContent?.trim()))).toEqual([
      currentYear,
      currentYear - 1,
      currentYear - 2,
    ]);
    yearOptions[1].click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(reportService.getFarmCycleSummary).toHaveBeenLastCalledWith(
      'farm-1',
      `${currentYear - 1}-01-01`,
      `${currentYear - 1}-12-31`,
      expect.any(Function),
    );

    (fixture.nativeElement as HTMLElement)
      .querySelector<HTMLButtonElement>('.insight-period-button')!
      .click();
    await fixture.whenStable();
    expect(reportService.getFarmCycleSummary).toHaveBeenLastCalledWith(
      'farm-1',
      null,
      null,
      expect.any(Function),
    );

    (fixture.nativeElement as HTMLElement)
      .querySelectorAll<HTMLButtonElement>('.insight-period-button')[1]
      .click();
    await fixture.whenStable();
    const dateInputs = (fixture.nativeElement as HTMLElement)
      .querySelectorAll<HTMLInputElement>('.custom-date-range input[type="date"]');
    dateInputs[0].value = `${currentYear}-02-01`;
    dateInputs[0].dispatchEvent(new Event('change'));
    dateInputs[1].value = `${currentYear}-02-20`;
    dateInputs[1].dispatchEvent(new Event('change'));
    (fixture.nativeElement as HTMLElement)
      .querySelector<HTMLButtonElement>('.custom-date-range button')!
      .click();
    await fixture.whenStable();
    expect(reportService.getFarmCycleSummary).toHaveBeenLastCalledWith(
      'farm-1',
      `${currentYear}-02-01`,
      `${currentYear}-02-20`,
      expect.any(Function),
    );

    fixture.componentInstance['globalInsights'].set({ ...globalSummary, totalInputCost: 4000 });
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('.global-summary-kpis .analytics-kpi:last-child span')?.textContent).toBe('Loss');

    fixture.destroy();
  });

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
