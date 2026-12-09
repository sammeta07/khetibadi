import { CommonModule } from '@angular/common';
import { Component, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { normalizeFarmId } from '../../../shared/utils/farm-id.util';
import {
  GodownCategory,
  GodownItem,
  GodownPurchase,
  GodownService,
  GodownStock,
} from './godown.service';

type GodownTab = 'stock' | 'purchases' | 'items';
type CategoryFilter = 'ALL' | GodownCategory;

const categoryOptions: Array<{ value: GodownCategory; label: string; use: string }> = [
  { value: 'FERTILIZER_PESTICIDE', label: 'Fertilizers & Pesticides', use: 'Entry Tab' },
  { value: 'PLANTATION', label: 'Plantation', use: 'Chunks Plantation' },
  { value: 'FIELD_SUPPLY', label: 'Field Supplies', use: 'Entry Tab' },
  { value: 'PACKAGING', label: 'Packaging', use: 'Exports Dispatch' },
];

@Component({
  selector: 'app-godown',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './godown.component.html',
  styleUrl: './godown.component.scss',
})
export class GodownComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly service = inject(GodownService);
  private readonly destroyRef = inject(DestroyRef);

  readonly farmId = signal('');
  readonly activeTab = signal<GodownTab>('stock');
  readonly categoryFilter = signal<CategoryFilter>('ALL');
  readonly lowStockOnly = signal(false);
  readonly items = signal<GodownItem[]>([]);
  readonly stocks = signal<GodownStock[]>([]);
  readonly purchases = signal<GodownPurchase[]>([]);
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly showPurchaseForm = signal(false);
  readonly quickAddFromPurchase = signal(false);
  readonly error = signal('');
  readonly categories = categoryOptions;
  readonly units = ['kg', 'litre', 'bag', 'pcs', 'roll', 'box'];

  itemForm = { name: '', category: 'FERTILIZER_PESTICIDE' as GodownCategory, unit: 'kg', lowStockThreshold: 0 };
  purchaseForm = {
    purchaseDate: new Date().toISOString().slice(0, 10),
    supplierName: '',
    invoiceNo: '',
    paymentStatus: 'PAID' as 'PAID' | 'PENDING',
    notes: '',
  };
  purchaseLines: Array<{ itemId: string; quantity: number | null; unitPrice: number | null }> = [
    { itemId: '', quantity: null, unitPrice: null },
  ];

  ngOnInit(): void {
    this.route.parent?.paramMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((params) => {
        const farmId = normalizeFarmId(params.get('farmId'));
        if (!farmId) {
          this.error.set('A valid farm is required to open Godown.');
          this.loading.set(false);
          return;
        }
        this.farmId.set(farmId);
        void this.reload();
      });
  }

  get filteredStocks(): GodownStock[] {
    return this.stocks().filter((stock) => {
      const categoryOk = this.categoryFilter() === 'ALL' || stock.category === this.categoryFilter();
      const lowOk = !this.lowStockOnly() || stock.isLowStock;
      return categoryOk && lowOk;
    });
  }

  get totalStockValue(): number {
    return this.stocks().reduce((sum, stock) => sum + stock.stockValue, 0);
  }

  get lowStockCount(): number {
    return this.stocks().filter((stock) => stock.isLowStock).length;
  }

  get purchaseTotal(): number {
    return this.purchaseLines.reduce(
      (sum, line) => sum + Number(line.quantity || 0) * Number(line.unitPrice || 0),
      0,
    );
  }

  get activeItems(): GodownItem[] {
    return this.items().filter((item) => item.isActive);
  }

  categoryLabel(category: string): string {
    return categoryOptions.find((option) => option.value === category)?.label ?? category;
  }

  consumptionLabel(category: string): string {
    return categoryOptions.find((option) => option.value === category)?.use ?? '';
  }

  stockPercent(stock: GodownStock): number {
    return stock.purchasedQty > 0
      ? Math.min(100, Math.max(0, (stock.availableQty / stock.purchasedQty) * 100))
      : 0;
  }

  toggleLowStockFilter(): void {
    this.lowStockOnly.update((current) => !current);
  }

  buyMoreForItem(itemId: string): void {
    this.activeTab.set('purchases');
    this.showPurchaseForm.set(true);
    this.purchaseLines = [{ itemId, quantity: null, unitPrice: null }];
  }

  closePurchaseForm(): void {
    if (!this.saving()) {
      this.showPurchaseForm.set(false);
    }
  }

  stockForItem(itemId: string): GodownStock | undefined {
    return this.stocks().find((stock) => stock.itemId === itemId);
  }

  async reload(): Promise<void> {
    if (!this.farmId()) return;
    this.loading.set(true);
    this.error.set('');
    try {
      const data = await this.service.load(this.farmId());
      this.items.set(data.godownItems ?? []);
      this.stocks.set(data.godownStockSummary ?? []);
      this.purchases.set(data.godownPurchases ?? []);
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Godown data could not be loaded.');
    } finally {
      this.loading.set(false);
    }
  }

  async saveItem(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    this.saving.set(true);
    this.error.set('');
    try {
      await this.service.createItem(this.farmId(), {
        ...this.itemForm,
        lowStockThreshold: Number(this.itemForm.lowStockThreshold),
      });
      this.itemForm = { name: '', category: 'FERTILIZER_PESTICIDE', unit: 'kg', lowStockThreshold: 0 };
      await this.reload();
      if (this.quickAddFromPurchase()) {
        this.quickAddFromPurchase.set(false);
        this.activeTab.set('purchases');
        this.showPurchaseForm.set(true);
      }
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Item could not be saved.');
    } finally {
      this.saving.set(false);
    }
  }

  addPurchaseLine(): void {
    this.purchaseLines = [...this.purchaseLines, { itemId: '', quantity: null, unitPrice: null }];
  }

  removePurchaseLine(index: number): void {
    if (this.purchaseLines.length > 1) {
      this.purchaseLines = this.purchaseLines.filter((_, lineIndex) => lineIndex !== index);
    }
  }

  async savePurchase(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const lines = this.purchaseLines.map((line) => ({
      itemId: line.itemId,
      quantity: Number(line.quantity),
      unitPrice: Number(line.unitPrice),
    }));
    if (lines.some((line) => !line.itemId || line.quantity <= 0 || line.unitPrice < 0)) {
      this.error.set('Select an item and enter a positive quantity and valid rate for every row.');
      return;
    }
    this.saving.set(true);
    this.error.set('');
    try {
      await this.service.createPurchase({
        farmId: this.farmId(),
        ...this.purchaseForm,
        invoiceNo: this.purchaseForm.invoiceNo.trim() || null,
        notes: this.purchaseForm.notes.trim() || null,
        items: lines,
      });
      this.showPurchaseForm.set(false);
      this.purchaseLines = [{ itemId: '', quantity: null, unitPrice: null }];
      this.purchaseForm = {
        purchaseDate: new Date().toISOString().slice(0, 10),
        supplierName: '',
        invoiceNo: '',
        paymentStatus: 'PAID',
        notes: '',
      };
      await this.reload();
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Purchase could not be saved.');
    } finally {
      this.saving.set(false);
    }
  }

  async markPaid(purchase: GodownPurchase): Promise<void> {
    this.error.set('');
    try {
      await this.service.markPaid(this.farmId(), purchase.id);
      await this.reload();
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Payment status could not be updated.');
    }
  }

  async toggleItem(item: GodownItem): Promise<void> {
    this.saving.set(true);
    this.error.set('');
    try {
      await this.service.updateItem(this.farmId(), item.id, {
        name: item.name,
        category: item.category,
        unit: item.unit,
        lowStockThreshold: item.lowStockThreshold,
        isActive: !item.isActive,
      });
      await this.reload();
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Item status could not be updated.');
    } finally {
      this.saving.set(false);
    }
  }
}