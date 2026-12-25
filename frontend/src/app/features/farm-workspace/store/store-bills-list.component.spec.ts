import { TestBed } from '@angular/core/testing';
import type {
  GodownPurchaseCategoryGroup,
  GodownPurchaseGroup,
} from '../godown/godown.models';
import type { GodownPurchase } from '../godown/godown.service';
import { StoreBillsListComponent } from './store-bills-list.component';

describe('StoreBillsListComponent', () => {
  it('renders compact bill totals and emits actions while respecting the busy state', async () => {
    const purchase: GodownPurchase = {
      id: 'bill-1',
      purchaseDate: '2026-12-15',
      supplierId: 'supplier-1',
      supplierName: 'Green Supplies',
      invoiceNo: null,
      paymentStatus: 'PENDING',
      totalAmount: 20,
      notes: null,
      items: [{
        id: 'bill-item-1',
        itemId: 'item-1',
        itemName: 'Fertilizer',
        category: 'FERTILIZER',
        unit: 'bag',
        quantity: 2,
        unitPrice: 10,
        totalPrice: 20,
      }],
    };
    const supplierGroups: GodownPurchaseGroup[] = [{
      key: 'green supplies',
      supplierName: 'Green Supplies',
      purchases: [purchase],
      hasPendingPurchase: true,
    }];
    const categoryGroups: GodownPurchaseCategoryGroup[] = [];

    await TestBed.configureTestingModule({
      imports: [StoreBillsListComponent],
    }).compileComponents();

    const fixture = TestBed.createComponent(StoreBillsListComponent);
    fixture.componentRef.setInput('grouping', 'supplier');
    fixture.componentRef.setInput('supplierGroups', supplierGroups);
    fixture.componentRef.setInput('categoryGroups', categoryGroups);
    fixture.componentRef.setInput('collapsedSuppliers', new Set<string>());
    fixture.componentRef.setInput('collapsedCategories', new Set());
    fixture.componentRef.setInput('purchaseFormOpen', false);
    fixture.componentRef.setInput('saving', true);
    fixture.componentRef.setInput('itemLabel', (item: GodownPurchase['items'][number]) => item.itemName);
    fixture.componentRef.setInput('categoryLabel', (category: string) => category);
    fixture.detectChanges();

    const scrollContainer = fixture.nativeElement as HTMLElement;
    expect(getComputedStyle(scrollContainer).overflowY).toBe('auto');
    expect(getComputedStyle(scrollContainer).overscrollBehaviorY).toBe('contain');

    const supplierToggle = vi.fn();
    const markPaid = vi.fn();
    fixture.componentInstance.supplierToggle.subscribe(supplierToggle);
    fixture.componentInstance.markPaid.subscribe(markPaid);

    const inlineTotal = fixture.nativeElement.querySelector('.purchase-inline-total');
    expect(inlineTotal.textContent).toContain('₹20');
    expect(inlineTotal.getAttribute('aria-label')).toContain('Grand total');
    expect(fixture.nativeElement.querySelector('.purchase-total')).toBeNull();
    expect((fixture.nativeElement.querySelector('.mark-paid-btn') as HTMLButtonElement).disabled).toBe(true);

    (fixture.nativeElement.querySelector('.supplier-group-toggle') as HTMLButtonElement).click();
    (fixture.nativeElement.querySelector('.mark-paid-btn') as HTMLButtonElement).click();
    expect(supplierToggle).toHaveBeenCalledWith('green supplies');
    expect(markPaid).not.toHaveBeenCalled();

    fixture.componentRef.setInput('saving', false);
    fixture.detectChanges();
    (fixture.nativeElement.querySelector('.mark-paid-btn') as HTMLButtonElement).click();
    expect(markPaid).toHaveBeenCalledWith(purchase);

    fixture.destroy();
  });
});
