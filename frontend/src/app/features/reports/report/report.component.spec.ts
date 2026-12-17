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
import { GodownService } from '../../farm-workspace/godown/godown.service';

describe('ReportComponent', () => {
  it('disables report actions and ignores action handlers when reports are empty', async () => {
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
    const authState = new AuthStateService();
    authState.setUser(user);
    authState.setActiveFarmId(farm.id);
    const reportService = {
      getFarmPlots: vi.fn().mockResolvedValue([]),
      getFarmReport: vi.fn().mockResolvedValue({ dailyEntries: [], plantations: [] }),
    };

    await TestBed.configureTestingModule({
      imports: [ReportComponent],
      providers: [
        provideRouter([]),
        { provide: AuthStateService, useValue: authState },
        { provide: ReportService, useValue: reportService },
        { provide: ExportDispatchService, useValue: { getExportDispatches: vi.fn().mockResolvedValue([]) } },
        { provide: GodownService, useValue: { getInventoryReport: vi.fn().mockResolvedValue({ stocks: [], movements: [] }) } },
        { provide: NotificationService, useValue: { success: vi.fn(), error: vi.fn() } },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(ReportComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    await vi.waitFor(() => expect(fixture.componentInstance['loading']()).toBe(false));
    authState.setUser({ ...user });
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(reportService.getFarmPlots).toHaveBeenCalledOnce();
    expect(reportService.getFarmReport).toHaveBeenCalledOnce();
    const buttons = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('.report-card-actions button'),
    );
    expect(buttons).toHaveLength(9);
    expect(buttons.every((button) => button.disabled)).toBe(true);

    await fixture.componentInstance['downloadReport']('plantation');
    await fixture.componentInstance['shareReport']('plantation');
    fixture.componentInstance['openReportViewer']('plantation');
    await fixture.componentInstance['downloadReport']('fertilizer');
    await fixture.componentInstance['shareReport']('fertilizer');
    fixture.componentInstance['openReportViewer']('fertilizer');

    expect(fixture.componentInstance['activeReport']()).toBeNull();
    expect(fixture.componentInstance['activeActions']().size).toBe(0);

    fixture.componentInstance['loading'].set(true);
    fixture.detectChanges();
    expect(
      (fixture.nativeElement as HTMLElement).querySelectorAll('.report-skeleton-card'),
    ).toHaveLength(2);
    expect((fixture.nativeElement as HTMLElement).querySelector('.report-action-grid')).toBeNull();
  });

  it('loads the initial month range consistently in filters, counts, and the fertilizer viewer', async () => {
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
    const fromDate = getMonthStartDate();
    const toDate = getTodayDate();
    const reportService = {
      getFarmPlots: vi.fn().mockResolvedValue([]),
      getFarmReport: vi.fn().mockResolvedValue({
        dailyEntries: [{
          id: 'entry-1',
          entry_date: toDate,
          chunk_code: 'C1',
          fertilizer_name: 'Magnesium',
          unit: 'kg',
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
        chunk_id: null,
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
    const exportDispatchService = {
      getExportDispatches: vi.fn().mockResolvedValue([
        dispatch,
        {
          ...dispatch,
          id: 'dispatch-2',
          created_at: `${toDate}T11:00:00Z`,
          total_boxes: 5,
          total_weight_kg: 25,
          total_amount: 1250,
          amount_received: 1000,
          items: [{
            ...dispatch.items[0],
            id: 'dispatch-item-2',
            dispatch_id: 'dispatch-2',
            quantity: 25,
            boxes_sold: 5,
            weight_kg: 25,
            line_amount: 1250,
          }],
        },
      ]),
    };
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
        { provide: GodownService, useValue: { getInventoryReport: vi.fn().mockResolvedValue({ stocks: [], movements: [] }) } },
        { provide: NotificationService, useValue: { success: vi.fn(), error: vi.fn() } },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(ReportComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const component = fixture.componentInstance;
    await vi.waitFor(() => expect(component['rows']()).toHaveLength(1));
    fixture.detectChanges();
    expect(component['datePreset']()).toBe('month');
    expect(component['filters'].getRawValue()).toEqual({ fromDate, toDate, chunkId: '' });
    expect(reportService.getFarmReport).toHaveBeenCalledWith(
      farm.id,
      fromDate,
      toDate,
      null,
      expect.any(Function),
    );
    const dateInputs = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLInputElement>('.report-filter-fields input[type="date"]'),
    );
    expect(dateInputs.map((input) => input.value)).toEqual([fromDate, toDate]);
    expect(dateInputs.every((input) => input.disabled)).toBe(true);
    expect(Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('.report-count-badge'),
    ).map((badge) => badge.textContent?.trim())).toEqual(['1 entries', '1 entries', '2 entries']);

    component['openReportViewer']('fertilizer');
    fixture.detectChanges();
    expect(component['reportViewerDateRange']()).toContain(formatDateForDisplay(toDate));
    expect((fixture.nativeElement as HTMLElement).querySelector('.report-viewer-metadata')?.textContent)
      .toContain('North Farm • All chunks');
    expect((fixture.nativeElement as HTMLElement).querySelector('.report-viewer-date-range')?.textContent)
      .toContain(formatDateForDisplay(toDate));
    expect(
      (fixture.nativeElement as HTMLElement).querySelector('.fertilizer-log-pill')?.textContent?.trim(),
    ).toBe('Magnesium');

    const backdrop = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.report-viewer-backdrop');
    const dialog = backdrop?.querySelector<HTMLElement>('[role="dialog"]');
    expect(dialog).not.toBeNull();
    dialog?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(component['activeReport']()).toBe('fertilizer');
    backdrop?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(component['activeReport']()).toBeNull();

    component['openReportViewer']('exports');
    fixture.detectChanges();
    expect(component['exportCompanyGroups']()).toHaveLength(1);
    expect(component['exportCompanyGroups']()[0]).toMatchObject({
      location: 'Durg',
      totalBoxes: 15,
      totalWeightKg: 75,
      totalAmount: 3750,
      totalReceived: 2500,
      totalDue: 1250,
    });
    const exportCompanyCard = (fixture.nativeElement as HTMLElement).querySelector('.export-company-card');
    expect(exportCompanyCard?.textContent).toContain('Lulu Mall And Fruits');
    expect(exportCompanyCard?.textContent).toContain('Durg');
    expect(exportCompanyCard?.querySelectorAll('.export-company-dispatch')).toHaveLength(2);
    expect(exportDispatchService.getExportDispatches).toHaveBeenCalledWith(farm.id);
  });
});
