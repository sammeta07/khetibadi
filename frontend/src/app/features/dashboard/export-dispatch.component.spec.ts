import { TestBed } from '@angular/core/testing';
import { NotificationService } from '../../core/notifications/notification.service';
import { ChunkPlantation } from './farm-workspace.service';
import {
  DispatchBuyer,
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
    notes: null,
    created_by: '2',
    created_at: '2026-12-07T10:00:00Z',
    chunk_code: 'C1',
    plantation_name: 'Jaam',
  };
  const plantation: ChunkPlantation = {
    id: '21',
    chunk_id: '11',
    farm_id: '1',
    plant_name: 'Jaam',
    plant_category: 'TREE',
    plant_count: 12,
    expected_yield_type: 'FRUIT',
    expected_yield_qty: 100,
    expected_yield_unit: 'box',
    planted_date: null,
    created_by: '2',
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

  it('keeps packing and dispatch actions separate and submits packed stock', async () => {
    const exportService = {
      getHarvestBatches: vi.fn().mockResolvedValue([batch]),
      getExportDispatches: vi.fn().mockResolvedValue([]),
      getDispatchBuyers: vi.fn().mockResolvedValue([]),
      createDispatchBuyer: vi.fn(),
      createHarvestBatch: vi.fn().mockResolvedValue(batch),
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
    fixture.componentRef.setInput('chunks', [
      { id: '11', farm_id: '1', plot_code: 'C1', is_active: true, isDisabled: false },
      { id: '12', farm_id: '1', plot_code: 'C2', is_active: true, isDisabled: true },
    ]);
    fixture.componentRef.setInput('plantations', [plantation]);
    fixture.detectChanges();
    await fixture.whenStable();
    await vi.waitFor(() => expect(fixture.componentInstance['loading']()).toBe(false));
    fixture.detectChanges();

    const component = fixture.componentInstance;
    const primaryAction = fixture.nativeElement.querySelector('.exports-toolbar .primary-action') as HTMLButtonElement;
    expect(primaryAction.textContent.trim()).toBe('+ Add Stock');
    expect(primaryAction.disabled).toBe(false);
    primaryAction.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('#stock-dialog-title').textContent.trim()).toBe('Add Stock');
    expect(fixture.nativeElement.textContent).toContain('Save Stock');
    expect(fixture.nativeElement.textContent).not.toContain('Save & Dispatch');
    expect(fixture.nativeElement.textContent).toContain('Grade C');
    expect(fixture.nativeElement.textContent).toContain('Grade D');
    expect(fixture.nativeElement.textContent).not.toContain('Type 1');
    expect(fixture.nativeElement.textContent).not.toContain('Type 2');

    component['stockForm'].setValue({
      harvestDate: '2026-12-07',
      chunkId: '11',
      plantationId: '21',
      gradeName: 'Grade A',
      totalBoxes: 15,
      totalWeightKg: 150,
      notes: '',
    });
    await component['saveStock']();

    expect(exportService.createHarvestBatch).toHaveBeenCalledWith({
      farmId: '1',
      chunkId: '11',
      plantationId: '21',
      cropName: 'Jaam',
      gradeName: 'Grade A',
      harvestDate: '2026-12-07',
      totalBoxes: 15,
      totalWeightKg: 150,
      notes: null,
    });
    expect(fixture.nativeElement.querySelector('.exports-success')).toBeNull();
    expect(notifications.success).toHaveBeenCalledWith('Packed stock saved.');

    fixture.nativeElement.querySelectorAll('.exports-subtabs button')[1].click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.exports-toolbar .primary-action').textContent.trim()).toBe('+ New Dispatch');
  });

  it('creates dispatches from separate stock batches with calculated line totals', async () => {
    const exportService = {
      getHarvestBatches: vi.fn().mockResolvedValue([batch]),
      getExportDispatches: vi.fn().mockResolvedValue([]),
      getDispatchBuyers: vi.fn().mockResolvedValue(savedBuyers),
      createDispatchBuyer: vi.fn(),
      createHarvestBatch: vi.fn(),
      createExportDispatch: vi.fn().mockResolvedValue({ id: '61' }),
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
    fixture.componentRef.setInput('chunks', [
      { id: '11', farm_id: '1', plot_code: 'C1', is_active: true, isDisabled: false },
    ]);
    fixture.componentRef.setInput('plantations', [plantation]);
    fixture.detectChanges();
    await fixture.whenStable();
    await vi.waitFor(() => expect(fixture.componentInstance['loading']()).toBe(false));
    fixture.detectChanges();

    const component = fixture.componentInstance;
    component['openDispatchModal']();
    component['dispatchForm'].patchValue({
      dispatchDate: '2026-12-07',
      buyerId: savedBuyers[1].id,
      paymentStatus: 'PARTIAL',
      amountReceived: 50,
    });
    component['dispatchItems'].at(0).patchValue({
      harvestBatchId: '50',
      boxesSold: 3,
      weightKg: 20,
      ratePerKg: 10.5,
    });

    expect(component['lineTotal'](component['dispatchItems'].at(0))).toBe(210);
    expect(component['grandTotal']()).toBe(210);
    await component['saveDispatch']();

    expect(exportService.createExportDispatch).toHaveBeenCalledWith({
      farmId: '1',
      buyerId: savedBuyers[1].id,
      dispatchDate: '2026-12-07',
      amountReceived: 50,
      paymentStatus: 'PARTIAL',
      notes: null,
      items: [{
        harvestBatchId: '50',
        boxesSold: 3,
        weightKg: 20,
        ratePerKg: 10.5,
      }],
    });
  });

  it('creates a buyer from dispatch and preserves progress while selecting it', async () => {
    const newBuyer: DispatchBuyer = {
      id: '00000000-0000-4000-8000-000000000092',
      farm_id: '1',
      company_name: 'Green Produce',
      location: 'Nashik',
      contact_person: 'Anita Rao',
      contact_mobile: null,
      created_at: '2026-12-07T13:00:00Z',
      updated_at: '2026-12-07T13:00:00Z',
    };
    const getDispatchBuyers = vi.fn()
      .mockResolvedValueOnce(savedBuyers)
      .mockResolvedValueOnce([newBuyer, ...savedBuyers]);
    const exportService = {
      getHarvestBatches: vi.fn().mockResolvedValue([batch]),
      getExportDispatches: vi.fn().mockResolvedValue([]),
      getDispatchBuyers,
      createDispatchBuyer: vi.fn().mockResolvedValue(newBuyer),
      createHarvestBatch: vi.fn(),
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
    fixture.componentRef.setInput('chunks', [
      { id: '11', farm_id: '1', plot_code: 'C1', is_active: true, isDisabled: false },
    ]);
    fixture.componentRef.setInput('plantations', [plantation]);
    fixture.detectChanges();
    await fixture.whenStable();
    await vi.waitFor(() => expect(fixture.componentInstance['loading']()).toBe(false));

    const component = fixture.componentInstance;
    component['openDispatchModal']();
    fixture.detectChanges();

    component['dispatchForm'].patchValue({ dispatchDate: '2026-12-06' });
    (fixture.nativeElement.querySelector('.buyer-select-label button') as HTMLButtonElement).click();
    fixture.detectChanges();
    component['buyerForm'].setValue({
      companyName: 'Green Produce',
      contactPerson: 'Anita Rao',
      location: 'Nashik',
      contactMobile: '',
    });
    await component['saveCompany']();
    fixture.detectChanges();

    expect(exportService.createDispatchBuyer).toHaveBeenCalledWith({
      farmId: '1',
      companyName: 'Green Produce',
      contactPerson: 'Anita Rao',
      location: 'Nashik',
      contactMobile: null,
    });
    expect(component['dispatchModalOpen']()).toBe(true);
    expect(component['addCompanyModalOpen']()).toBe(false);
    expect(component['dispatchForm'].controls.dispatchDate.value).toBe('2026-12-06');
    expect(component['dispatchForm'].controls.buyerId.value).toBe(newBuyer.id);
    expect(fixture.nativeElement.querySelector('#dispatch-buyer-id').value).toBe(newBuyer.id);
    expect(fixture.nativeElement.textContent).toContain('Anita Rao');
    expect(fixture.nativeElement.querySelector('#dispatch-company-name')).toBeNull();
  });
});
