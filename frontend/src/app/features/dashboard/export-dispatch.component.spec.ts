import { TestBed } from '@angular/core/testing';
import { NotificationService } from '../../core/notifications/notification.service';
import {
  DispatchBuyer,
  ExportDispatch,
  ExportDispatchService,
  HarvestBatch,
} from './export-dispatch.service';
import { ExportDispatchComponent } from './export-dispatch.component';

describe('ExportDispatchComponent', () => {
  const batch: HarvestBatch = {
    id: '50',
    farm_id: '1',
    chunk_id: '11',
    plantation_id: '21',
    crop_name: 'Jaam',
    grade_name: 'Grade A',
    harvest_date: '2026-12-07',
    total_boxes: 15,
    remaining_boxes: 15,
    total_weight_kg: 150,
    remaining_weight_kg: 150,
    quantity: 150,
    remaining_quantity: 150,
    unit: 'kg',
    notes: null,
    created_by: '2',
    created_at: '2026-12-07T10:00:00Z',
    chunk_code: 'C1',
    plantation_name: 'Jaam',
  };
  const savedBuyers: DispatchBuyer[] = [
    {
      id: '00000000-0000-4000-8000-000000000090',
      farm_id: '1',
      company_name: 'Other Produce',
      location: 'Pune',
      contact_person: 'Mira Shah',
      contact_mobile: '9000000001',
      created_at: '2026-12-07T12:00:00Z',
      updated_at: '2026-12-07T12:00:00Z',
    },
    {
      id: '00000000-0000-4000-8000-000000000091',
      farm_id: '1',
      company_name: 'Fresh Exports',
      location: 'Mumbai',
      contact_person: 'Ravi Sharma',
      contact_mobile: '9000000002',
      created_at: '2026-12-06T12:00:00Z',
      updated_at: '2026-12-06T12:00:00Z',
    },
  ];
  it('shows harvested stock as a compact read-only inventory view', async () => {
    const exportService = {
      getHarvestBatches: vi.fn().mockResolvedValue([batch]),
      getExportDispatches: vi.fn().mockResolvedValue([]),
      getDispatchBuyers: vi.fn().mockResolvedValue([]),
      createDispatchBuyer: vi.fn(),
      updateDispatchBuyer: vi.fn(),
      createExportDispatch: vi.fn(),
      updateDispatchPayment: vi.fn(),
    };
    const notifications = { success: vi.fn(), error: vi.fn() };

    await TestBed.configureTestingModule({
      imports: [ExportDispatchComponent],
      providers: [
        { provide: ExportDispatchService, useValue: exportService },
        { provide: NotificationService, useValue: notifications },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(ExportDispatchComponent);
    fixture.componentRef.setInput('farmId', '1');
    fixture.detectChanges();
    await fixture.whenStable();
    await vi.waitFor(() => expect(fixture.componentInstance['loading']()).toBe(false));
    fixture.detectChanges();

    const component = fixture.componentInstance;
    expect(fixture.nativeElement.querySelector('.kpi-pending-zero')).not.toBeNull();
    expect(component['availableDispatchItems']().map((item) => item.gradeName)).toEqual(['Grade A']);
    component['dispatches'].set([{
      id: '61',
      farm_id: '1',
      buyer_id: savedBuyers[0].id,
      dispatch_date: '2026-12-07',
      company_name: 'Other Produce',
      location: 'Pune',
      contact_person: 'Mira Shah',
      contact_mobile: null,
      total_boxes: 10,
      total_weight_kg: 100,
      total_amount: 2820,
      amount_received: 820,
      payment_status: 'PARTIAL',
      notes: null,
      created_by: '2',
      created_at: '2026-12-07T10:00:00Z',
      items: [],
    } satisfies ExportDispatch]);
    fixture.detectChanges();
    expect(component['totalReceivedAmount']()).toBe(820);
    const kpiPills = [...fixture.nativeElement.querySelectorAll('.kpi-pill')] as HTMLElement[];
    expect(kpiPills.map((pill) => pill.querySelector('span')?.textContent?.trim())).toEqual([
      'Total:',
      'Received:',
      'Pending:',
    ]);
    expect(kpiPills).toHaveLength(3);
    expect(kpiPills[0].textContent).toContain('₹2,820.00');
    expect(kpiPills[1].textContent).toContain('₹820.00');
    expect(kpiPills[2].textContent).toContain('₹2,000.00');
    expect(kpiPills[2].classList.contains('kpi-pending-positive')).toBe(true);

    const stockGroup = fixture.nativeElement.querySelector('.stock-group-card') as HTMLElement;
    expect(stockGroup.textContent).toContain('Jaam');
    expect(stockGroup.querySelector('.stock-total-badge')?.textContent).toContain('150 kg');
    expect(stockGroup.querySelector('.stock-grade-summary-badge')).toBeNull();
    expect(stockGroup.querySelector('.chunk-breakdown')).toBeNull();
    expect(stockGroup.querySelector('.stock-group-chevron')).not.toBeNull();
    component['toggleStockCrop'](component['stockGroups']()[0].key);
    fixture.detectChanges();
    expect(stockGroup.textContent).toContain('07 Dec 2026');
    expect(stockGroup.textContent).toContain('150 / 150 kg');
    expect(stockGroup.querySelector('.crop-grades-list')?.classList.contains('is-expanded')).toBe(true);
    expect(stockGroup.querySelector('.stock-grade-card')?.textContent).toContain('150 kg');
    expect(stockGroup.querySelector('.stock-grade-dispatch')).toBeNull();
    expect(component['dispatchModalOpen']()).toBe(false);
    component['batches'].set([{ ...batch, unit: 'piece' }]);
    const pieceStockItem = component['availableDispatchItems']()[0];
    expect(pieceStockItem.unit).toBe('piece');
    expect(component['formatUnit'](pieceStockItem.unit)).toBe('Pieces');
    component['batches'].set([
      { ...batch, id: '52', crop_name: 'Sitafal', grade_name: 'Grade B' },
      { ...batch, id: '53', crop_name: ' jaam  ', grade_name: 'Grade B' },
      { ...batch, id: '54', crop_name: 'Dragon', grade_name: 'Grade A' },
      { ...batch, id: '55', crop_name: 'Jaam', grade_name: 'Grade A' },
      {
        ...batch,
        id: '56',
        crop_name: 'Exhausted',
        remaining_boxes: 0,
        remaining_weight_kg: 0,
        remaining_quantity: 0,
      },
      { ...batch, id: '57', grade_name: 'Grade D' },
    ]);
    expect(component['stockGroups']().map((group) => group.cropName.toLowerCase())).toEqual([
      'dragon',
      'jaam',
      'sitafal',
    ]);
    const jaamGroup = component['stockGroups']().find((group) => group.key === 'jaam');
    expect(jaamGroup?.remainingByUnit).toEqual([{ unit: 'kg', quantity: 300 }]);
    expect(jaamGroup?.grades.map((grade) => grade.gradeName)).toEqual(['Grade A', 'Grade B']);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.stock-group-card')).toHaveLength(3);
    const jaamCard = [...fixture.nativeElement.querySelectorAll('.stock-group-card') as NodeListOf<HTMLElement>]
      .find((card) => card.querySelector('.stock-total-badge')?.textContent?.includes('300 kg'));
    expect(jaamCard?.querySelectorAll('.stock-grade-badge')).toHaveLength(2);
    expect(jaamCard?.querySelectorAll('.stock-grade-card')).toHaveLength(2);
    component['batches'].set([batch]);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.exports-toolbar .primary-action')).toBeNull();
    expect(fixture.nativeElement.querySelector('#stock-dialog-title')).toBeNull();
    expect(fixture.nativeElement.textContent).not.toContain('Add Stock');
    expect(fixture.nativeElement.querySelector('.stock-group-card')).not.toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Jaam');
    expect(fixture.nativeElement.textContent).toContain('150 kg');
    component['batches'].set([
      {
        ...batch,
        id: 'pieces-batch',
        total_boxes: 0,
        remaining_boxes: 0,
        total_weight_kg: 0,
        remaining_weight_kg: 0,
        quantity: 12,
        remaining_quantity: 12,
        unit: 'pieces',
      },
      {
        ...batch,
        id: 'kg-batch',
        total_boxes: 0,
        remaining_boxes: 0,
        total_weight_kg: 0,
        remaining_weight_kg: 0,
        quantity: 135,
        remaining_quantity: 135,
        unit: 'kg',
      },
    ]);
    fixture.detectChanges();
    expect(component['stockGroups']()).toHaveLength(1);
    expect(component['stockGroups']()[0].remainingByUnit).toEqual([
      { unit: 'pieces', quantity: 12 },
      { unit: 'kg', quantity: 135 },
    ]);
    expect(fixture.nativeElement.querySelector('.stock-group-card')?.textContent)
      .toContain('12 Pieces');
    expect(fixture.nativeElement.querySelector('.stock-group-card')?.textContent)
      .toContain('135 kg');
    expect(component['formatUnit']('box')).toBe('Boxes');
    component['batches'].set([batch]);
    fixture.detectChanges();

    fixture.nativeElement.querySelectorAll('.exports-subtabs button')[1].click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.exports-toolbar .primary-action').textContent.trim()).toBe('+ New Dispatch');
  });

  it('creates dispatches from separate stock batches with calculated line totals', async () => {
    const notifications = { success: vi.fn(), error: vi.fn() };
    const exportService = {
      getHarvestBatches: vi.fn().mockResolvedValue([batch]),
      getExportDispatches: vi.fn().mockResolvedValue([]),
      getDispatchBuyers: vi.fn().mockResolvedValue(savedBuyers),
      createDispatchBuyer: vi.fn(),
      updateDispatchBuyer: vi.fn(),
      createExportDispatch: vi.fn().mockResolvedValue({ id: '61' }),
      updateDispatchPayment: vi.fn(),
    };

    await TestBed.configureTestingModule({
      imports: [ExportDispatchComponent],
      providers: [
        { provide: ExportDispatchService, useValue: exportService },
        { provide: NotificationService, useValue: notifications },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(ExportDispatchComponent);
    fixture.componentRef.setInput('farmId', '1');
    fixture.detectChanges();
    await fixture.whenStable();
    await vi.waitFor(() => expect(fixture.componentInstance['loading']()).toBe(false));
    fixture.detectChanges();

    const component = fixture.componentInstance;
    component['openDispatchModal']();
    await component['saveDispatch']();
    fixture.detectChanges();
    expect(exportService.createExportDispatch).not.toHaveBeenCalled();
    expect(notifications.error).toHaveBeenCalledWith('Select a saved company before creating the dispatch.');
    expect(fixture.nativeElement.querySelector('.dispatch-dialog [role="alert"]').textContent).toContain('Select a saved company');

    component['dispatchForm'].patchValue({
      dispatchDate: '2026-12-07',
      buyerId: savedBuyers[1].id,
      paymentStatus: 'PARTIAL',
      amountReceived: 50,
    });
    const dispatchItem = component['dispatchItems'].at(0);
    const dispatchCheckbox = fixture.nativeElement.querySelector('.dispatch-stock-item-header input') as HTMLInputElement;
    dispatchCheckbox.checked = true;
    dispatchCheckbox.dispatchEvent(new Event('change', { bubbles: true }));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.dispatch-item-config-dialog')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('#dispatch-item-config-title').textContent).toContain('Jaam · Grade A');
    component['cancelDispatchItemDialog']();
    fixture.detectChanges();
    expect((fixture.nativeElement.querySelector('.dispatch-stock-item-header input') as HTMLInputElement).checked).toBe(false);
    expect(component['selectedDispatchItemCount']()).toBe(0);

    const reopenedCheckbox = fixture.nativeElement.querySelector('.dispatch-stock-item-header input') as HTMLInputElement;
    reopenedCheckbox.checked = true;
    reopenedCheckbox.dispatchEvent(new Event('change', { bubbles: true }));
    fixture.detectChanges();
    component['dispatchItemDraftForm'].patchValue({
      quantity: 20,
      ratePerUnit: 10.5,
    });
    component['confirmDispatchItemDialog']();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.dispatch-item-config-dialog')).toBeNull();
    expect(fixture.nativeElement.querySelector('.dispatch-stock-item-summary').textContent).toContain('Qty: 20 kg @ ₹10.5/kg');
    expect(fixture.nativeElement.querySelector('.dispatch-stock-item-summary').textContent).not.toContain('C1');
    expect(fixture.nativeElement.querySelector('.dispatch-stock-item-summary').textContent).not.toContain('07 Dec 2026');
    expect(component['lineTotal'](dispatchItem)).toBe(210);
    expect(component['grandTotal']()).toBe(210);
    component['dispatchForm'].controls.amountReceived.setValue(105);
    component['onDispatchAmountChange']();
    expect(component['dispatchForm'].controls.paymentStatus.value).toBe('PARTIAL');
    component['dispatchForm'].controls.amountReceived.setValue(210);
    component['onDispatchAmountChange']();
    expect(component['dispatchForm'].controls.paymentStatus.value).toBe('PAID');
    component['dispatchForm'].controls.amountReceived.setValue(0);
    component['onDispatchAmountChange']();
    expect(component['dispatchForm'].controls.paymentStatus.value).toBe('PENDING');
    component['dispatchForm'].controls.paymentStatus.setValue('PAID');
    component['onDispatchPaymentStatusChange']();
    expect(component['dispatchForm'].controls.amountReceived.value).toBe(210);
    component['dispatchForm'].controls.paymentStatus.setValue('PENDING');
    component['onDispatchPaymentStatusChange']();
    expect(component['dispatchForm'].controls.amountReceived.value).toBe(0);
    component['dispatchForm'].controls.paymentStatus.setValue('PARTIAL');
    const dispatchAmountInput = document.createElement('input');
    vi.spyOn(dispatchAmountInput, 'focus');
    component['onDispatchPaymentStatusChange'](dispatchAmountInput);
    expect(dispatchAmountInput.focus).toHaveBeenCalled();
    component['dispatchForm'].patchValue({ paymentStatus: 'PARTIAL', amountReceived: 50 });
    expect(component['dispatchForm'].valid).toBe(true);
    await component['saveDispatch']();

    expect(component['errorMessage']()).toBe('');
    expect(exportService.createExportDispatch).toHaveBeenCalledWith({
      farmId: '1',
      buyerId: savedBuyers[1].id,
      dispatchDate: '2026-12-07',
      amountReceived: 50,
      paymentStatus: 'PARTIAL',
      notes: null,
      items: [{
        harvestBatchId: '50',
        cropName: 'Jaam',
        gradeName: 'Grade A',
        quantity: 20,
        unit: 'kg',
        ratePerUnit: 10.5,
      }],
    });
  });

  it('selects a saved buyer from dispatch and preserves the dispatch date', async () => {
    const exportService = {
      getHarvestBatches: vi.fn().mockResolvedValue([batch]),
      getExportDispatches: vi.fn().mockResolvedValue([]),
      getDispatchBuyers: vi.fn().mockResolvedValue(savedBuyers),
      createExportDispatch: vi.fn(),
      updateDispatchPayment: vi.fn(),
    };

    await TestBed.configureTestingModule({
      imports: [ExportDispatchComponent],
      providers: [
        { provide: ExportDispatchService, useValue: exportService },
        { provide: NotificationService, useValue: { success: vi.fn(), error: vi.fn() } },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(ExportDispatchComponent);
    fixture.componentRef.setInput('farmId', '1');
    fixture.detectChanges();
    await fixture.whenStable();
    await vi.waitFor(() => expect(fixture.componentInstance['loading']()).toBe(false));

    const component = fixture.componentInstance;
    component['openDispatchModal']();
    fixture.detectChanges();

    component['dispatchForm'].patchValue({ dispatchDate: '2026-12-06' });
    (fixture.nativeElement.querySelector('.buyer-select-trigger') as HTMLButtonElement).click();
    fixture.detectChanges();
    const companyOption = [...fixture.nativeElement.querySelectorAll('.buyer-select-option') as NodeListOf<HTMLButtonElement>]
      .find((option) => option.textContent?.includes(savedBuyers[0].company_name));
    companyOption?.click();
    fixture.detectChanges();

    expect(component['dispatchModalOpen']()).toBe(true);
    expect(component['dispatchForm'].controls.dispatchDate.value).toBe('2026-12-06');
    expect(component['dispatchForm'].controls.buyerId.value).toBe(savedBuyers[0].id);
    expect(fixture.nativeElement.textContent).toContain(savedBuyers[0].contact_person);
  });

  it('caps additional payment at the due amount and submits the cumulative received total', async () => {
    const dispatch: ExportDispatch = {
      id: '61',
      farm_id: '1',
      buyer_id: savedBuyers[1].id,
      dispatch_date: '2026-12-07',
      company_name: 'Fresh Exports',
      location: 'Mumbai',
      contact_person: 'Ravi Sharma',
      contact_mobile: null,
      total_boxes: 10,
      total_weight_kg: 100,
      total_amount: 1320,
      amount_received: 320,
      payment_status: 'PARTIAL',
      notes: null,
      created_by: '2',
      created_at: '2026-12-07T10:00:00Z',
      items: [],
    };
    const updatedDispatch = { ...dispatch, amount_received: 520 };
    const exportService = {
      getHarvestBatches: vi.fn().mockResolvedValue([batch]),
      getExportDispatches: vi.fn().mockResolvedValue([dispatch]),
      getDispatchBuyers: vi.fn().mockResolvedValue(savedBuyers),
      createDispatchBuyer: vi.fn(),
      updateDispatchBuyer: vi.fn(),
      createExportDispatch: vi.fn(),
      updateDispatchPayment: vi.fn().mockResolvedValue(updatedDispatch),
    };

    await TestBed.configureTestingModule({
      imports: [ExportDispatchComponent],
      providers: [
        { provide: ExportDispatchService, useValue: exportService },
        { provide: NotificationService, useValue: { success: vi.fn(), error: vi.fn() } },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(ExportDispatchComponent);
    fixture.componentRef.setInput('farmId', '1');
    fixture.detectChanges();
    await fixture.whenStable();
    await vi.waitFor(() => expect(fixture.componentInstance['loading']()).toBe(false));

    const component = fixture.componentInstance;
    component['selectTab']('dispatches');
    component['toggleDispatchBuyer'](component['companyDispatchGroups']()[0].key);
    fixture.detectChanges();
    (fixture.nativeElement.querySelector('.payment-open') as HTMLButtonElement).click();
    fixture.detectChanges();

    const input = fixture.nativeElement.querySelector('.payment-received-field input') as HTMLInputElement;
    expect(input.getAttribute('max')).toBe('1000');
    expect(input.value).toBe('0');
    input.value = '1320';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();
    expect(input.value).toBe('1000');
    expect(component['paymentForm'].controls.paymentStatus.value).toBe('PAID');

    const status = fixture.nativeElement.querySelector('.payment-edit select') as HTMLSelectElement;
    status.value = 'PARTIAL';
    status.dispatchEvent(new Event('change', { bubbles: true }));
    fixture.detectChanges();
    expect(input.value).toBe('0');
    expect(document.activeElement).toBe(input);
    status.value = 'PENDING';
    status.dispatchEvent(new Event('change', { bubbles: true }));
    fixture.detectChanges();
    expect(input.value).toBe('0');
    expect(component['paymentForm'].controls.paymentStatus.value).toBe('PARTIAL');

    input.value = '200';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();
    await component['savePayment'](dispatch);
    expect(exportService.updateDispatchPayment).toHaveBeenCalledWith(dispatch.id, 520, 'PARTIAL');
  });

  it('uses custom saved-company and payment-status dropdowns in dispatch', async () => {
    const exportService = {
      getHarvestBatches: vi.fn().mockResolvedValue([batch]),
      getExportDispatches: vi.fn().mockResolvedValue([]),
      getDispatchBuyers: vi.fn().mockResolvedValue(savedBuyers),
      createExportDispatch: vi.fn(),
      updateDispatchPayment: vi.fn(),
    };

    await TestBed.configureTestingModule({
      imports: [ExportDispatchComponent],
      providers: [
        { provide: ExportDispatchService, useValue: exportService },
        { provide: NotificationService, useValue: { success: vi.fn(), error: vi.fn() } },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(ExportDispatchComponent);
    fixture.componentRef.setInput('farmId', '1');
    fixture.detectChanges();
    await fixture.whenStable();
    await vi.waitFor(() => expect(fixture.componentInstance['loading']()).toBe(false));

    const component = fixture.componentInstance;
    component['openDispatchModal']();
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).not.toContain('Add / Edit Company');
    expect(fixture.nativeElement.querySelector('.buyer-edit-action')).toBeNull();
    fixture.nativeElement.querySelector('.buyer-select-trigger').click();
    fixture.detectChanges();
    const companyOption = [...fixture.nativeElement.querySelectorAll('.buyer-select-option') as NodeListOf<HTMLButtonElement>]
      .find((option) => option.textContent?.includes(savedBuyers[0].company_name));
    expect(companyOption).toBeTruthy();
    companyOption?.click();
    fixture.detectChanges();
    expect(component['dispatchForm'].controls.buyerId.value).toBe(savedBuyers[0].id);

    const dispatchCheckbox = fixture.nativeElement.querySelector('.dispatch-stock-item-header input') as HTMLInputElement;
    dispatchCheckbox.checked = true;
    dispatchCheckbox.dispatchEvent(new Event('change', { bubbles: true }));
    component['dispatchItems'].at(0).patchValue({
      quantity: 10,
      ratePerUnit: 20,
    });
    fixture.detectChanges();
    const statusTrigger = fixture.nativeElement.querySelector('.status-select-trigger') as HTMLButtonElement;
    expect(statusTrigger.textContent).toContain('Pending');
    statusTrigger.click();
    fixture.detectChanges();
    const paidOption = [...fixture.nativeElement.querySelectorAll('.status-select-option') as NodeListOf<HTMLButtonElement>]
      .find((option) => option.textContent?.trim() === 'Paid');
    expect(paidOption).toBeTruthy();
    paidOption?.click();
    fixture.detectChanges();

    expect(component['dispatchForm'].controls.paymentStatus.value).toBe('PAID');
    expect(component['dispatchForm'].controls.amountReceived.value).toBe(200);
    expect(statusTrigger.getAttribute('aria-expanded')).toBe('false');
  });

  it('groups dispatches by normalized buyer name while preserving individual records', async () => {
    const exportService = {
      getHarvestBatches: vi.fn().mockResolvedValue([]),
      getExportDispatches: vi.fn().mockResolvedValue([]),
      getDispatchBuyers: vi.fn().mockResolvedValue([]),
      createDispatchBuyer: vi.fn(),
      updateDispatchBuyer: vi.fn(),
      createExportDispatch: vi.fn(),
      updateDispatchPayment: vi.fn(),
    };
    await TestBed.configureTestingModule({
      imports: [ExportDispatchComponent],
      providers: [
        { provide: ExportDispatchService, useValue: exportService },
        { provide: NotificationService, useValue: { success: vi.fn(), error: vi.fn() } },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(ExportDispatchComponent);
    fixture.componentRef.setInput('farmId', '1');
    fixture.detectChanges();
    await fixture.whenStable();
    await vi.waitFor(() => expect(fixture.componentInstance['loading']()).toBe(false));

    const component = fixture.componentInstance;
    const makeDispatch = (
      overrides: Partial<ExportDispatch>,
    ): ExportDispatch => ({
      id: 'dispatch-default',
      farm_id: '1',
      buyer_id: null,
      dispatch_date: '2026-12-06',
      company_name: 'Lulu Mall And Fruits',
      location: 'Durg',
      contact_person: 'Ganesh Gupta',
      contact_mobile: '457896895',
      total_boxes: 1,
      total_weight_kg: 12,
      total_amount: 660,
      amount_received: 600,
      payment_status: 'PARTIAL',
      notes: null,
      created_by: '2',
      created_at: '2026-12-06T10:00:00Z',
      items: [{
        id: 'item-default',
        dispatch_id: 'dispatch-default',
        harvest_batch_id: null,
        chunk_id: null,
        crop_name: 'Sitafal Sapling',
        grade_name: 'Grade B',
        quantity: 12,
        unit: 'kg',
        rate_per_unit: 55,
        boxes_sold: 1,
        weight_kg: 12,
        rate_per_kg: 55,
        line_amount: 660,
        chunk_code: null,
      }],
      ...overrides,
    });
    component['dispatches'].set([
      makeDispatch({
        id: 'older',
        dispatch_date: '2026-12-05',
        created_at: '2026-12-05T10:00:00Z',
        company_name: ' lulu mall and fruits ',
        total_boxes: 3,
        total_weight_kg: 8,
        total_amount: 360,
        amount_received: 360,
        payment_status: 'PAID',
        contact_person: 'Older Contact',
        contact_mobile: null,
      }),
      makeDispatch({
        id: 'newer',
        dispatch_date: '2026-12-07',
        created_at: '2026-12-07T10:00:00Z',
      }),
      makeDispatch({
        id: 'other-company',
        company_name: 'Other Produce',
        dispatch_date: '2026-12-04',
      }),
    ]);
    component['selectTab']('dispatches');
    fixture.detectChanges();

    const groups = component['companyDispatchGroups']();
    expect(groups).toHaveLength(2);
    expect(groups[0]).toMatchObject({
      companyName: 'Lulu Mall And Fruits',
      contactSummary: 'Ganesh Gupta · 457896895 · Durg',
      totalBoxes: 4,
      totalKg: 20,
      totalAmount: 1020,
      totalReceived: 960,
      totalDue: 60,
      dispatchCount: 2,
    });
    expect(groups[0].dispatches.map((dispatch) => dispatch.id)).toEqual(['newer', 'older']);
    expect(groups[0].dispatches.map((dispatch) => dispatch.status)).toEqual(['PARTIAL', 'PAID']);

    const companyCards = [...fixture.nativeElement.querySelectorAll('.company-dispatch-card')] as HTMLElement[];
    expect(companyCards).toHaveLength(2);
    expect(companyCards[0].querySelector('.company-dispatch-toggle')?.getAttribute('aria-expanded'))
      .toBe('false');
    expect(companyCards[0].querySelectorAll('.dispatch-subcard')).toHaveLength(0);
    component['toggleDispatchBuyer'](groups[0].key);
    fixture.detectChanges();
    expect(companyCards[0].querySelectorAll('.dispatch-subcard')).toHaveLength(2);
    expect(companyCards[0].textContent).toContain('Ganesh Gupta · 457896895 · Durg');
    expect(companyCards[0].querySelector('.dispatch-item-name')?.textContent)
      .toContain('Sitafal · Grade B');
    expect(companyCards[0].querySelector('.dispatch-item-quantity')?.textContent)
      .toContain('1 Boxes (12 kg) @ ₹55.00/kg');
    expect(companyCards[0].querySelectorAll('.payment-open')).toHaveLength(1);
    expect(companyCards[0].querySelectorAll('.dispatch-payment-summary')).toHaveLength(1);
  });

  it('hides export mutations and blocks their handlers in read-only mode', async () => {
    const exportService = {
      getHarvestBatches: vi.fn().mockResolvedValue([batch]),
      getExportDispatches: vi.fn().mockResolvedValue([]),
      getDispatchBuyers: vi.fn().mockResolvedValue(savedBuyers),
      createDispatchBuyer: vi.fn(),
      updateDispatchBuyer: vi.fn(),
      createExportDispatch: vi.fn(),
      updateDispatchPayment: vi.fn(),
    };
    await TestBed.configureTestingModule({
      imports: [ExportDispatchComponent],
      providers: [
        { provide: ExportDispatchService, useValue: exportService },
        { provide: NotificationService, useValue: { success: vi.fn(), error: vi.fn() } },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(ExportDispatchComponent);
    fixture.componentRef.setInput('farmId', '1');
    fixture.componentRef.setInput('readonly', true);
    fixture.detectChanges();
    await fixture.whenStable();
    await vi.waitFor(() => expect(fixture.componentInstance['loading']()).toBe(false));

    const component = fixture.componentInstance;
    expect(fixture.nativeElement.querySelector('.exports-toolbar .primary-action')).toBeNull();
    component['activeTab'].set('dispatches');
    const dispatch: ExportDispatch = {
      id: 'readonly-dispatch',
      farm_id: '1',
      buyer_id: savedBuyers[0].id,
      dispatch_date: '2026-12-07',
      company_name: savedBuyers[0].company_name,
      location: savedBuyers[0].location,
      contact_person: savedBuyers[0].contact_person,
      contact_mobile: null,
      total_boxes: 10,
      total_weight_kg: 100,
      total_amount: 500,
      amount_received: 0,
      payment_status: 'PENDING',
      notes: null,
      created_by: '2',
      created_at: '2026-12-07T10:00:00Z',
      items: [],
    };
    component['dispatches'].set([dispatch]);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.payment-open')).toBeNull();

    component['startPaymentEdit'](dispatch);
    await component['saveDispatch']();
    await component['savePayment'](dispatch);
    expect(component['paymentEditId']()).toBeNull();
    expect(component['dispatchModalOpen']()).toBe(false);
    expect(exportService.createExportDispatch).not.toHaveBeenCalled();
    expect(exportService.updateDispatchPayment).not.toHaveBeenCalled();
  });
});
