import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthStateService } from '../../../core/auth/auth-state.service';
import { NotificationService } from '../../../core/notifications/notification.service';
import { Farm } from '../../../shared/models/farm.models';
import { AppUser } from '../../../shared/models/user.models';
import { formatDateForDisplay, getMonthStartDate, getTodayDate } from '../../../shared/utils/local-date.util';
import { ReportService } from './report.service';
import { ReportComponent } from './report.component';
import { ExportDispatchService } from '../../dashboard/export-dispatch/export-dispatch.service';

describe('ReportComponent', () => {
  function createFarmAndUser(): { farm: Farm; user: AppUser } {
    const farm: Farm = { id: '1', farm_name: 'North Farm', location: null, owner_id: '2' };
    const user: AppUser = {
      id: '2',
      name: 'Owner',
      mobile: '+919876543210',
      email: null,
      ownedFarms: [farm],
      managedFarms: [],
      workerFarms: [],
      farmMemberships: [{ farm, role: 'OWNER' }],
    };
    return { farm, user };
  }

  it('keeps report actions disabled when the selected chunk cycle has no entries', async () => {
    const { farm, user } = createFarmAndUser();
    const fromDate = getMonthStartDate();
    const toDate = getTodayDate();
    const reportService = {
      getFarmPlots: vi.fn().mockResolvedValue([{ id: 'chunk-1', farm_id: farm.id, plot_code: 'C1' }]),
      getChunkCycles: vi.fn().mockResolvedValue([{
        id: 'chunk-1-cycle-1',
        chunkId: 'chunk-1',
        cycleNumber: 1,
        startDate: fromDate,
        endDate: toDate,
        isOngoing: true,
      }]),
      getFarmReport: vi.fn().mockResolvedValue({ dailyEntries: [], plantations: [] }),
    };
    const exportDispatchService = { getExportDispatches: vi.fn().mockResolvedValue([]) };
    const authState = new AuthStateService();
    authState.setUser(user);
    authState.setActiveFarmId(farm.id);

    await TestBed.configureTestingModule({
      imports: [ReportComponent],
      providers: [
        provideRouter([]),
        { provide: AuthStateService, useValue: authState },
        { provide: ReportService, useValue: reportService },
        { provide: ExportDispatchService, useValue: exportDispatchService },
        { provide: NotificationService, useValue: { success: vi.fn(), error: vi.fn() } },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(ReportComponent);
    fixture.componentRef.setInput('chunk', { id: 'chunk-1', farm_id: farm.id, plot_code: 'C1' });
    fixture.detectChanges();
    await fixture.whenStable();
    const component = fixture.componentInstance;
    await vi.waitFor(() => expect(component['loading']()).toBe(false));
    fixture.detectChanges();

    expect(reportService.getFarmReport).toHaveBeenCalledWith(
      farm.id,
      fromDate,
      toDate,
      'chunk-1',
      expect.any(Function),
    );
    expect(exportDispatchService.getExportDispatches).toHaveBeenCalledWith(
      farm.id,
      'chunk-1',
      fromDate,
      toDate,
    );
    const buttons = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('.report-card-actions button'),
    );
    expect(buttons).toHaveLength(9);
    expect(buttons.every((button) => button.disabled)).toBe(true);

    await component['downloadReport']('plantation');
    await component['shareReport']('plantation');
    component['openReportViewer']('plantation');
    expect(component['activeReport']()).toBeNull();
    expect(component['activeActions']().size).toBe(0);
    fixture.destroy();
  });

  it('filters farm-wide reports by All, year, and custom periods', async () => {
    const { farm, user } = createFarmAndUser();
    const currentYear = new Date().getFullYear();
    const reportService = {
      getFarmStartYear: vi.fn().mockResolvedValue(currentYear - 2),
      getFarmPlots: vi.fn().mockResolvedValue([
        { id: 'chunk-1', farm_id: farm.id, plot_code: 'C1' },
      ]),
      getFarmReport: vi.fn().mockResolvedValue({ dailyEntries: [], plantations: [] }),
    };
    const exportDispatchService = { getExportDispatches: vi.fn().mockResolvedValue([]) };
    const authState = new AuthStateService();
    authState.setUser(user);
    authState.setActiveFarmId(farm.id);

    await TestBed.configureTestingModule({
      imports: [ReportComponent],
      providers: [
        provideRouter([]),
        { provide: AuthStateService, useValue: authState },
        { provide: ReportService, useValue: reportService },
        { provide: ExportDispatchService, useValue: exportDispatchService },
        { provide: NotificationService, useValue: { success: vi.fn(), error: vi.fn() } },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(ReportComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    await vi.waitFor(() => expect(component['loading']()).toBe(false));
    fixture.detectChanges();

    expect(reportService.getFarmStartYear).toHaveBeenCalledWith(farm.id);
    expect(reportService.getFarmReport).toHaveBeenLastCalledWith(
      farm.id,
      `${currentYear}-01-01`,
      `${currentYear}-12-31`,
      null,
      expect.any(Function),
    );

    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.workspace-report')?.contains(root.querySelector('.report-period-controls')))
      .toBe(false);
    expect(Array.from(root.querySelectorAll('.report-period-controls button'))
      .filter((button) => !button.classList.contains('report-year-trigger'))
      .map((button) => button.textContent?.trim()))
      .toEqual(['All', 'Custom']);

    root.querySelector<HTMLButtonElement>('.report-period-button')!.click();
    await vi.waitFor(() => expect(reportService.getFarmReport).toHaveBeenLastCalledWith(
      farm.id,
      null,
      null,
      null,
      expect.any(Function),
    ));

    root.querySelector<HTMLButtonElement>('.report-year-trigger')!.click();
    fixture.detectChanges();
    const yearOptions = root.querySelectorAll<HTMLButtonElement>('.report-year-option');
    expect(Array.from(yearOptions).map((option) => Number(option.textContent?.trim()))).toEqual([
      currentYear,
      currentYear - 1,
      currentYear - 2,
    ]);
    yearOptions[1].click();
    await vi.waitFor(() => expect(reportService.getFarmReport).toHaveBeenLastCalledWith(
      farm.id,
      `${currentYear - 1}-01-01`,
      `${currentYear - 1}-12-31`,
      null,
      expect.any(Function),
    ));

    root.querySelectorAll<HTMLButtonElement>('.report-period-button')[1].click();
    fixture.detectChanges();
    const dateInputs = root.querySelectorAll<HTMLInputElement>('.report-date-input');
    expect(dateInputs).toHaveLength(2);
    dateInputs[0].value = `${currentYear}-02-01`;
    dateInputs[0].dispatchEvent(new Event('input', { bubbles: true }));
    dateInputs[1].value = `${currentYear}-02-20`;
    dateInputs[1].dispatchEvent(new Event('input', { bubbles: true }));
    await vi.waitFor(() => expect(reportService.getFarmReport).toHaveBeenLastCalledWith(
      farm.id,
      `${currentYear}-02-01`,
      `${currentYear}-02-20`,
      null,
      expect.any(Function),
    ));

    fixture.destroy();
  });

  it('defaults to the first chunk current cycle and scopes the report viewer data', async () => {
    const { farm, user } = createFarmAndUser();
    const fromDate = getMonthStartDate();
    const toDate = getTodayDate();
    const reportService = {
      getFarmPlots: vi.fn().mockResolvedValue([
        { id: 'chunk-1', farm_id: farm.id, plot_code: 'C1' },
        { id: 'chunk-2', farm_id: farm.id, plot_code: 'C2' },
      ]),
      getChunkCycles: vi.fn().mockResolvedValue([{
        id: 'chunk-1-cycle-1',
        chunkId: 'chunk-1',
        cycleNumber: 1,
        startDate: fromDate,
        endDate: toDate,
        isOngoing: true,
      }]),
      getFarmReport: vi.fn().mockResolvedValue({
        dailyEntries: [{
          id: 'entry-1',
          entry_date: toDate,
          chunk_code: 'C1',
          fertilizer_name: 'Magnesium',
          unit: 'kg',
          quantity: 3,
          entered_by: 'John Doe',
        }],
        plantations: [{
          id: 'plantation-1',
          chunk_id: 'chunk-1',
          farm_id: farm.id,
          plant_name: 'Jaam',
          plant_category: 'TREE',
          plant_count: 50,
          expected_yield_type: 'FRUIT',
          expected_yield_qty: 2500,
          expected_yield_unit: 'pieces',
          planted_date: toDate,
          created_by: user.id,
          chunk_code: 'C1',
        }],
      }),
    };
    const dispatch = {
      id: 'dispatch-1',
      farm_id: farm.id,
      buyer_id: null,
      dispatch_date: toDate,
      company_name: 'Lulu Mall And Fruits',
      location: 'Durg',
      contact_person: 'Ravi',
      contact_mobile: null,
      total_boxes: 10,
      total_weight_kg: 50,
      total_amount: 2500,
      amount_received: 1500,
      payment_status: 'PARTIAL' as const,
      notes: null,
      created_by: user.id,
      created_at: `${toDate}T12:00:00Z`,
      items: [{
        id: 'dispatch-item-1',
        dispatch_id: 'dispatch-1',
        harvest_batch_id: null,
        chunk_id: 'chunk-1',
        crop_name: 'Jaam',
        grade_name: 'Grade A',
        quantity: 50,
        unit: 'kg',
        rate_per_unit: 50,
        boxes_sold: 10,
        weight_kg: 50,
        rate_per_kg: 50,
        line_amount: 2500,
        chunk_code: 'C1',
      }],
    };
    const exportDispatchService = { getExportDispatches: vi.fn().mockResolvedValue([dispatch]) };
    const authState = new AuthStateService();
    authState.setUser(user);
    authState.setActiveFarmId(farm.id);

    await TestBed.configureTestingModule({
      imports: [ReportComponent],
      providers: [
        provideRouter([]),
        { provide: AuthStateService, useValue: authState },
        { provide: ReportService, useValue: reportService },
        { provide: ExportDispatchService, useValue: exportDispatchService },
        { provide: NotificationService, useValue: { success: vi.fn(), error: vi.fn() } },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(ReportComponent);
    fixture.componentRef.setInput('chunk', { id: 'chunk-1', farm_id: farm.id, plot_code: 'C1' });
    fixture.detectChanges();
    await fixture.whenStable();
    const component = fixture.componentInstance;
    await vi.waitFor(() => expect(component['rows']()).toHaveLength(1));
    fixture.detectChanges();

    expect(component['filters'].getRawValue()).toEqual({
      fromDate,
      toDate,
      chunkId: 'chunk-1',
    });
    expect(component['selectedCycleId']()).toBe('chunk-1-cycle-1');
    expect(reportService.getFarmReport).toHaveBeenCalledWith(
      farm.id,
      fromDate,
      toDate,
      'chunk-1',
      expect.any(Function),
    );
    expect(exportDispatchService.getExportDispatches).toHaveBeenCalledWith(
      farm.id,
      'chunk-1',
      fromDate,
      toDate,
    );
    const templateText = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(templateText).not.toContain('All chunks');
    expect(templateText).not.toContain('Inventory & Input Costs');
    expect(Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('.report-action-card h2'),
    ).map((heading) => heading.textContent?.trim())).toEqual([
      'Plantation Logs',
      'Fertilizer Logs',
      'Export Logs',
    ]);

    component['openReportViewer']('fertilizer');
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('.report-viewer')?.classList.contains('bottom-sheet')).toBe(true);
    expect(component['reportViewerDateRange']()).toContain(formatDateForDisplay(toDate));
    expect((fixture.nativeElement as HTMLElement).querySelector('.report-viewer-metadata')?.textContent)
      .toContain('North Farm • C1');
    expect((fixture.nativeElement as HTMLElement).querySelector('.fertilizer-log-pill')?.textContent?.trim())
      .toBe('Magnesium');

    const backdrop = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.report-viewer-backdrop');
    backdrop?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    component['openReportViewer']('exports');
    fixture.detectChanges();
    expect(component['exportCompanyGroups']()).toHaveLength(1);
    expect(component['exportCompanyGroups']()[0]).toMatchObject({
      location: 'Durg',
      totalBoxes: 10,
      totalAmount: 2500,
      totalReceived: 1500,
      totalDue: 1000,
    });
    fixture.destroy();
  });
});
