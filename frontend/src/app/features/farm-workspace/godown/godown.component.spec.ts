import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { of } from 'rxjs';
import { ExportDispatchService } from '../../dashboard/export-dispatch/export-dispatch.service';
import { GodownComponent } from './godown.component';
import { GodownService } from './godown.service';

describe('GodownComponent', () => {
  it('loads each menu on demand and caches it for the selected farm', async () => {
    const purchaseItem = {
      id: 'plantation-item-1',
      farmId: '42',
      name: 'Amrud / Guava Sapling',
      category: 'PLANTATION' as const,
      variety: null,
      unit: 'plant',
      isReturnable: false,
      issuedQuantity: 0,
      isActive: true,
    };
    const godownService = {
      getStockInOverview: vi.fn().mockResolvedValue([]),
      getPurchases: vi.fn().mockResolvedValue([]),
      getSuppliers: vi.fn().mockResolvedValue([]),
      getPurchaseFormData: vi.fn().mockResolvedValue({
        godownItems: [purchaseItem],
        godownSuppliers: [],
      }),
    };
    const dispatchService = {
      getDispatchBuyers: vi.fn().mockResolvedValue([]),
    };

    await TestBed.configureTestingModule({
      imports: [GodownComponent],
      providers: [
        {
          provide: ActivatedRoute,
          useValue: {
            parent: { paramMap: of(convertToParamMap({ farmId: '42' })) },
            pathFromRoot: [{ paramMap: of(convertToParamMap({ farmId: '42' })) }],
          },
        },
        { provide: GodownService, useValue: godownService },
        { provide: ExportDispatchService, useValue: dispatchService },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(GodownComponent);
    fixture.detectChanges();
    await fixture.whenStable();

    const menuItems = Array.from(
      fixture.nativeElement.querySelectorAll('.godown-tabs .segmented-tab'),
      (item: Element) => item.textContent?.trim() ?? '',
    );
    expect(menuItems).toEqual(['Buyer', 'Supplier', 'Godown', 'Bills']);

    expect(godownService.getStockInOverview).toHaveBeenCalledTimes(1);
    expect(godownService.getPurchases).not.toHaveBeenCalled();
    expect(godownService.getSuppliers).not.toHaveBeenCalled();
    expect(dispatchService.getDispatchBuyers).not.toHaveBeenCalled();

    const component = fixture.componentInstance;
    await component.selectTab('purchases');
    await component.selectTab('buyers');
    await component.selectTab('suppliers');
    await component.selectTab('stock');
    await component.selectTab('purchases');

    expect(godownService.getStockInOverview).toHaveBeenCalledTimes(1);
    expect(godownService.getPurchases).toHaveBeenCalledTimes(1);
    expect(godownService.getSuppliers).toHaveBeenCalledTimes(1);
    expect(dispatchService.getDispatchBuyers).toHaveBeenCalledTimes(1);

    await component.buyMoreForItem(purchaseItem.id, purchaseItem.category);
    fixture.detectChanges();

    expect(component.purchaseLines).toHaveLength(1);
    expect(component.purchaseLines[0].itemId).toBe(purchaseItem.id);
    component.purchaseLines[0].quantity = 2;
    component.purchaseLines[0].unitPrice = 15;
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.add-row-dashed-btn')).toBeNull();
    expect(fixture.nativeElement.querySelector('.remove-line')).toBeNull();
    expect(
      fixture.nativeElement.querySelector('.purchase-item-fixed')?.textContent,
    ).toContain('Amrud / Guava Sapling · plant');
    expect(fixture.nativeElement.querySelector('.purchase-items-section')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.purchase-line-card')).toBeNull();
    expect(fixture.nativeElement.querySelector('.line-subtotal')).toBeNull();
    expect(fixture.nativeElement.querySelector('.grand-total-row')).toBeNull();
    expect(component.purchaseTotal).toBe(30);
    expect(fixture.nativeElement.querySelector('.purchase-items-section')?.textContent).toContain('Total Amount');
    expect(fixture.nativeElement.querySelector('.purchase-total .total-amount')).not.toBeNull();

    fixture.destroy();
  });

  it('resets incompatible item units and plantation variety when the category changes', async () => {
    await TestBed.configureTestingModule({
      imports: [GodownComponent],
      providers: [
        { provide: ActivatedRoute, useValue: {} },
        { provide: GodownService, useValue: {} },
        { provide: ExportDispatchService, useValue: {} },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(GodownComponent);
    const component = fixture.componentInstance;
    component.itemForm = {
      name: 'Banana plant',
      category: 'PLANTATION',
      variety: 'Cavendish',
      unit: 'plant',
      isReturnable: false,
    };

    component.onItemCategoryChange('FERTILIZER');

    expect(component.itemForm.variety).toBe('');
    expect(component.itemForm.unit).toBe('bag');
    expect(component.units).toEqual(['bag', 'kg', 'litre', 'bottle']);

    fixture.destroy();
  });
});
