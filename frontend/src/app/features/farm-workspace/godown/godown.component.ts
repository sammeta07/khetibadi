import { CommonModule } from '@angular/common';
import { Component, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ConfirmDialogComponent } from '../../../shared/dialogs/confirm-dialog.component';
import { normalizeFarmId } from '../../../shared/utils/farm-id.util';
import { ChunkActionsService } from '../chunk-actions.service';
import {
  GodownCategory,
  GodownItem,
  GodownPurchase,
  GodownService,
  GodownStock,
} from './godown.service';

type GodownTab = 'stock' | 'purchases' | 'items';
interface GodownCategoryOption {
  value: GodownCategory;
  label: string;
}

interface GodownStockGroup {
  category: GodownCategory;
  label: string;
  stocks: GodownStock[];
}

interface GodownItemGroup {
  category: GodownCategory;
  label: string;
  items: GodownItem[];
}

interface GodownPurchaseGroup {
  key: string;
  supplierName: string;
  purchases: GodownPurchase[];
  hasPendingPurchase: boolean;
}

interface GodownPurchaseCategoryEntry {
  purchase: GodownPurchase;
  items: GodownPurchase['items'];
  categoryTotal: number;
}

interface GodownPurchaseCategoryGroup {
  category: GodownCategory;
  label: string;
  entries: GodownPurchaseCategoryEntry[];
  hasPendingPurchase: boolean;
}

const UNIT_OPTIONS_BY_CATEGORY: Partial<Record<GodownCategory, readonly string[]>> = {
  SETUP: ['truck', 'trolley', 'roll', 'bundle', 'pcs', 'kg', 'meter'],
  PLANTATION: ['pcs', 'plant', 'packet', 'bag', 'tray', 'bottle', 'kg'],
  IRRIGATION: ['pcs', 'roll', 'meter', 'litre', 'packet'],
  FERTILIZER: ['bag', 'kg', 'litre', 'bottle'],
  SPRAY: ['litre', 'ml', 'kg', 'gram', 'bottle', 'packet'],
  PRUNING: ['pcs', 'kg', 'roll', 'bundle'],
  COVERING: ['bundle', 'packet', 'pcs', 'kg'],
  HARVESTING: ['pcs', 'pair', 'bundle', 'crate', 'kg'],
  PACKING: ['box', 'pcs', 'roll', 'bundle', 'kg'],
  CLEARING: ['bag', 'kg', 'litre', 'pcs'],
  OTHER: [
    'kg', 'gram', 'litre', 'ml', 'pcs', 'bag', 'box', 'packet',
    'bottle', 'roll', 'bundle', 'truck', 'trolley', 'meter', 'pair', 'tray',
  ],
};

const FALLBACK_UNIT_OPTIONS = UNIT_OPTIONS_BY_CATEGORY.OTHER ?? ['kg'];

@Component({
  selector: 'app-godown',
  standalone: true,
  imports: [CommonModule, FormsModule, ConfirmDialogComponent],
  templateUrl: './godown.component.html',
  styleUrl: './godown.component.scss',
})
export class GodownComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly service = inject(GodownService);
  private readonly chunkActionsService = inject(ChunkActionsService);
  private readonly destroyRef = inject(DestroyRef);

  readonly farmId = signal('');
  readonly activeTab = signal<GodownTab>('stock');
  readonly items = signal<GodownItem[]>([]);
  readonly stocks = signal<GodownStock[]>([]);
  readonly purchases = signal<GodownPurchase[]>([]);
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly showItemForm = signal(false);
  readonly showPurchaseForm = signal(false);
  readonly quickAddFromPurchase = signal(false);
  readonly editingItem = signal<GodownItem | null>(null);
  readonly itemToDelete = signal<GodownItem | null>(null);
  readonly collapsedCategories = signal<ReadonlySet<string>>(new Set());
  readonly collapsedStockCategories = signal<ReadonlySet<GodownCategory>>(new Set());
  readonly collapsedPurchaseSuppliers = signal<ReadonlySet<string>>(new Set());
  readonly collapsedPurchaseCategories = signal<ReadonlySet<GodownCategory>>(new Set());
  readonly purchaseGrouping = signal<'supplier' | 'category'>('supplier');
  readonly error = signal('');
  readonly categories = signal<GodownCategoryOption[]>([]);
  readonly returningItemId = signal<string | null>(null);

  itemForm = {
    name: '',
    category: 'SETUP' as GodownCategory,
    variety: '',
    unit: 'truck',
    isReturnable: false,
  };
  returnForm = { quantity: null as number | null, damagedQuantity: 0 };
  purchaseForm = {
    purchaseDate: new Date().toISOString().slice(0, 10),
    supplierName: '',
    invoiceNo: '',
    paymentStatus: 'PAID' as 'PAID' | 'PENDING',
  };
  purchaseLines: Array<{
    category: GodownCategory | '';
    itemId: string;
    quantity: number | null;
    unitPrice: number | null;
  }> = [
    { category: '', itemId: '', quantity: null, unitPrice: null },
  ];

  get units(): readonly string[] {
    const options = UNIT_OPTIONS_BY_CATEGORY[this.itemForm.category] ?? FALLBACK_UNIT_OPTIONS;
    const item = this.editingItem();
    if (
      item?.category === this.itemForm.category &&
      item.unit === this.itemForm.unit &&
      !options.includes(this.itemForm.unit)
    ) {
      return [this.itemForm.unit, ...options];
    }
    return options;
  }

  onItemCategoryChange(category: GodownCategory): void {
    this.itemForm.category = category;
    if (category !== 'PLANTATION') {
      this.itemForm.variety = '';
    }
    const categoryUnits = UNIT_OPTIONS_BY_CATEGORY[category] ?? FALLBACK_UNIT_OPTIONS;
    if (!categoryUnits.includes(this.itemForm.unit)) {
      this.itemForm.unit = categoryUnits[0] ?? FALLBACK_UNIT_OPTIONS[0] ?? 'kg';
    }
  }

  openAddItemForm(): void {
    this.error.set('');
    this.editingItem.set(null);
    this.closeReturnForm();
    this.itemForm = {
      ...this.itemForm,
      name: '',
      variety: '',
      isReturnable: false,
    };
    this.onItemCategoryChange(this.itemForm.category);
    this.showItemForm.set(true);
  }

  openEditItemForm(item: GodownItem): void {
    this.error.set('');
    this.editingItem.set(item);
    this.closeReturnForm();
    this.itemForm = {
      name: item.name,
      category: item.category,
      variety: item.variety ?? '',
      unit: item.unit,
      isReturnable: item.isReturnable ?? false,
    };
    if (!this.categories().some((category) => category.value === item.category)) {
      this.categories.update((categories) => [
        ...categories,
        { value: item.category, label: this.categoryLabel(item.category) },
      ]);
    }
    this.showItemForm.set(true);
  }

  closeItemForm(): void {
    if (this.saving()) return;
    this.showItemForm.set(false);
    this.editingItem.set(null);
    this.quickAddFromPurchase.set(false);
    this.error.set('');
    this.closeReturnForm();
  }

  quickAddItemFromPurchase(): void {
    this.quickAddFromPurchase.set(true);
    this.activeTab.set('items');
    this.openAddItemForm();
  }

  itemLabel(item: { name?: string; itemName?: string; variety?: string | null }): string {
    const name = item.name ?? item.itemName ?? '';
    return item.variety ? `${name} (${item.variety})` : name;
  }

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

  get stockGroups(): GodownStockGroup[] {
    return this.groupStocksByCategory(this.stocks());
  }

  get purchaseGroups(): GodownPurchaseGroup[] {
    const groups = new Map<string, GodownPurchaseGroup>();
    for (const purchase of this.purchases()) {
      const supplierName =
        purchase.supplierName.trim().replace(/\s+/g, ' ') || 'Unknown supplier';
      const key = supplierName.toLocaleLowerCase();
      let group = groups.get(key);
      if (!group) {
        group = { key, supplierName, purchases: [], hasPendingPurchase: false };
        groups.set(key, group);
      }
      group.purchases.push(purchase);
      group.hasPendingPurchase ||= purchase.paymentStatus === 'PENDING';
    }
    return [...groups.values()].sort((a, b) =>
      a.supplierName.localeCompare(b.supplierName, undefined, { sensitivity: 'base' }),
    );
  }

  get purchaseCategoryGroups(): GodownPurchaseCategoryGroup[] {
    const groups = new Map<GodownCategory, GodownPurchaseCategoryGroup>();
    for (const purchase of this.purchases()) {
      const itemsByCategory = new Map<GodownCategory, GodownPurchase['items']>();
      for (const item of purchase.items) {
        const categoryItems = itemsByCategory.get(item.category) ?? [];
        categoryItems.push(item);
        itemsByCategory.set(item.category, categoryItems);
      }
      for (const [category, items] of itemsByCategory) {
        let group = groups.get(category);
        if (!group) {
          group = {
            category,
            label: this.categoryLabel(category),
            entries: [],
            hasPendingPurchase: false,
          };
          groups.set(category, group);
        }
        group.hasPendingPurchase ||= purchase.paymentStatus === 'PENDING';
        group.entries.push({
          purchase,
          items,
          categoryTotal: items.reduce((total, item) => total + item.totalPrice, 0),
        });
      }
    }

    return [...groups.values()]
      .map((group) => ({
        ...group,
        entries: group.entries.sort((a, b) =>
          b.purchase.purchaseDate.localeCompare(a.purchase.purchaseDate) ||
          a.purchase.supplierName.localeCompare(b.purchase.supplierName, undefined, {
            sensitivity: 'base',
          }) ||
          a.purchase.id.localeCompare(b.purchase.id, undefined, { numeric: true }),
        ),
      }))
      .sort((a, b) => this.compareCategoryOrder(a.category, b.category));
  }

  get totalStockValue(): number {
    return this.stocks().reduce((sum, stock) => sum + stock.stockValue, 0);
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

  purchaseItemsForCategory(category: GodownCategory | ''): GodownItem[] {
    return category ? this.activeItems.filter((item) => item.category === category) : [];
  }

  onPurchaseCategoryChange(index: number, category: GodownCategory | ''): void {
    const line = this.purchaseLines[index];
    if (!line) return;
    line.category = category;
    if (!this.purchaseItemsForCategory(category).some((item) => item.id === line.itemId)) {
      line.itemId = '';
    }
  }

  get inactiveItems(): GodownItem[] {
    return this.items().filter((item) => !item.isActive);
  }

  get activeItemGroups(): GodownItemGroup[] {
    return this.groupItemsByCategory(this.activeItems);
  }

  get inactiveItemGroups(): GodownItemGroup[] {
    return this.groupItemsByCategory(this.inactiveItems);
  }

  get itemDeleteMessage(): string {
    const item = this.itemToDelete();
    return item
      ? `Permanently delete "${this.itemLabel(item)}"? Items with stock or transaction history cannot be deleted; deactivate those instead.`
      : '';
  }

  get catalogItems(): GodownItem[] {
    return [...this.activeItems, ...this.inactiveItems];
  }

  private groupItemsByCategory(items: GodownItem[]): GodownItemGroup[] {
    const groups = new Map<GodownCategory, GodownItemGroup>();
    for (const item of [...items].sort((a, b) =>
      this.itemLabel(a).localeCompare(this.itemLabel(b), undefined, {
        sensitivity: 'base',
        numeric: true,
      }),
    )) {
      let group = groups.get(item.category);
      if (!group) {
        group = { category: item.category, label: this.categoryLabel(item.category), items: [] };
        groups.set(item.category, group);
      }
      group.items.push(item);
    }
    return [...groups.values()].sort((a, b) => this.compareCategoryOrder(a.category, b.category));
  }

  private groupStocksByCategory(stocks: GodownStock[]): GodownStockGroup[] {
    const groups = new Map<GodownCategory, GodownStockGroup>();
    for (const stock of [...stocks].sort((a, b) =>
      this.itemLabel(a).localeCompare(this.itemLabel(b), undefined, {
        sensitivity: 'base',
        numeric: true,
      }),
    )) {
      let group = groups.get(stock.category);
      if (!group) {
        group = {
          category: stock.category,
          label: this.categoryLabel(stock.category),
          stocks: [],
        };
        groups.set(stock.category, group);
      }
      group.stocks.push(stock);
    }
    return [...groups.values()].sort((a, b) => this.compareCategoryOrder(a.category, b.category));
  }

  private compareCategoryOrder(a: GodownCategory, b: GodownCategory): number {
    const categoryOrder = this.categories().map((category) => category.value);
    const aIndex = categoryOrder.indexOf(a);
    const bIndex = categoryOrder.indexOf(b);
    if (aIndex >= 0 || bIndex >= 0) {
      if (aIndex < 0) return 1;
      if (bIndex < 0) return -1;
      return aIndex - bIndex;
    }
    return this.categoryLabel(a).localeCompare(this.categoryLabel(b), undefined, {
      sensitivity: 'base',
    });
  }

  stockCategoryPanelId(category: GodownCategory): string {
    return `godown-stock-${category.toLowerCase()}`;
  }

  isStockCategoryCollapsed(category: GodownCategory): boolean {
    return this.collapsedStockCategories().has(category);
  }

  toggleStockCategory(category: GodownCategory): void {
    this.collapsedStockCategories.update((collapsed) => {
      const next = new Set(collapsed);
      if (next.has(category)) {
        next.delete(category);
      } else {
        next.add(category);
      }
      return next;
    });
  }

  expandAllStockCategories(): void {
    this.collapsedStockCategories.set(new Set());
  }

  collapseAllStockCategories(): void {
    this.collapsedStockCategories.set(new Set(this.stockGroups.map((group) => group.category)));
  }

  purchaseSupplierPanelId(key: string): string {
    return `godown-supplier-${encodeURIComponent(key)}`;
  }

  purchaseCategoryPanelId(category: GodownCategory): string {
    return `godown-purchase-category-${category.toLowerCase()}`;
  }

  isPurchaseSupplierCollapsed(key: string): boolean {
    return this.collapsedPurchaseSuppliers().has(key);
  }

  togglePurchaseSupplier(key: string): void {
    this.collapsedPurchaseSuppliers.update((collapsed) => {
      const next = new Set(collapsed);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }

  isPurchaseCategoryCollapsed(category: GodownCategory): boolean {
    return this.collapsedPurchaseCategories().has(category);
  }

  togglePurchaseCategory(category: GodownCategory): void {
    this.collapsedPurchaseCategories.update((collapsed) => {
      const next = new Set(collapsed);
      if (next.has(category)) {
        next.delete(category);
      } else {
        next.add(category);
      }
      return next;
    });
  }

  expandAllPurchaseGroups(): void {
    if (this.purchaseGrouping() === 'supplier') {
      this.collapsedPurchaseSuppliers.set(new Set());
    } else {
      this.collapsedPurchaseCategories.set(new Set());
    }
  }

  collapseAllPurchaseGroups(): void {
    if (this.purchaseGrouping() === 'supplier') {
      this.collapsedPurchaseSuppliers.set(new Set(
        this.purchaseGroups.map((group) => group.key),
      ));
    } else {
      this.collapsedPurchaseCategories.set(new Set(
        this.purchaseCategoryGroups.map((group) => group.category),
      ));
    }
  }

  categoryPanelId(category: GodownCategory, inactive = false): string {
    return `godown-items-${inactive ? 'inactive' : 'active'}-${category.toLowerCase()}`;
  }

  isCategoryCollapsed(category: GodownCategory, inactive = false): boolean {
    return this.collapsedCategories().has(`${inactive ? 'inactive' : 'active'}:${category}`);
  }

  toggleCategory(category: GodownCategory, inactive = false): void {
    const key = `${inactive ? 'inactive' : 'active'}:${category}`;
    this.collapsedCategories.update((collapsed) => {
      const next = new Set(collapsed);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }

  expandAllItemCategories(): void {
    this.collapsedCategories.set(new Set());
  }

  collapseAllItemCategories(): void {
    this.collapsedCategories.set(new Set([
      ...this.activeItemGroups.map((group) => `active:${group.category}`),
      ...this.inactiveItemGroups.map((group) => `inactive:${group.category}`),
    ]));
  }

  requestItemDelete(item: GodownItem): void {
    if (!this.saving()) {
      this.error.set('');
      this.itemToDelete.set(item);
    }
  }

  cancelItemDelete(): void {
    if (!this.saving()) {
      this.itemToDelete.set(null);
    }
  }

  async confirmItemDelete(): Promise<void> {
    const item = this.itemToDelete();
    if (!item || this.saving()) return;

    this.saving.set(true);
    this.error.set('');
    try {
      await this.service.deleteItem(this.farmId(), item.id);
      this.itemToDelete.set(null);
      await this.reload();
    } catch (error) {
      this.itemToDelete.set(null);
      this.error.set(error instanceof Error ? error.message : 'Item could not be deleted.');
    } finally {
      this.saving.set(false);
    }
  }

  categoryLabel(category: string): string {
    const categoryLabels: Record<string, string> = {
      FERTILIZER_PESTICIDE: 'Fertilizers & Pesticides',
      FIELD_SUPPLY: 'Field Supplies',
      PACKAGING: 'Packaging',
    };
    return this.categories().find((option) => option.value === category)?.label ??
      categoryLabels[category] ??
      category;
  }

  stockPercent(stock: GodownStock): number {
    return stock.purchasedQty > 0
      ? Math.min(100, Math.max(0, (stock.availableQty / stock.purchasedQty) * 100))
      : 0;
  }

  buyMoreForItem(itemId: string): void {
    this.activeTab.set('purchases');
    this.showPurchaseForm.set(true);
    const item = this.activeItems.find((candidate) => candidate.id === itemId);
    this.purchaseLines = [{
      category: item?.category ?? '',
      itemId,
      quantity: null,
      unitPrice: null,
    }];
  }

  closePurchaseForm(): void {
    if (!this.saving()) {
      this.showPurchaseForm.set(false);
    }
  }

  openReturnForm(item: GodownItem): void {
    this.returningItemId.set(item.id);
    this.returnForm = {
      quantity: item.issuedQuantity ?? null,
      damagedQuantity: 0,
    };
  }

  closeReturnForm(): void {
    this.returningItemId.set(null);
    this.returnForm = { quantity: null, damagedQuantity: 0 };
  }

  async saveItemReturn(event: SubmitEvent, item: GodownItem): Promise<void> {
    event.preventDefault();
    const quantity = Number(this.returnForm.quantity);
    const damagedQuantity = Number(this.returnForm.damagedQuantity);
    if (
      !Number.isFinite(quantity) || quantity <= 0 ||
      !Number.isFinite(damagedQuantity) || damagedQuantity < 0 ||
      damagedQuantity > quantity
    ) {
      this.error.set('Enter a valid returned quantity and optional damaged quantity.');
      return;
    }
    this.saving.set(true);
    this.error.set('');
    try {
      const updatedItem = await this.service.returnItem(this.farmId(), item.id, quantity, damagedQuantity);
      if (this.editingItem()?.id === item.id) {
        this.editingItem.set(updatedItem);
      }
      this.closeReturnForm();
      await this.reload();
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Item return could not be recorded.');
    } finally {
      this.saving.set(false);
    }
  }

  async reload(): Promise<void> {
    if (!this.farmId()) return;
    this.loading.set(true);
    this.error.set('');
    try {
      const [data, actions] = await Promise.all([
        this.service.load(this.farmId()),
        this.chunkActionsService.getActive(),
      ]);
      const categories: GodownCategoryOption[] = [
        ...actions.map((action) => ({
          value: action.code,
          label: action.label,
        })),
        { value: 'OTHER', label: 'Other' },
      ];
      this.categories.set(categories);
      if (!categories.some((category) => category.value === this.itemForm.category)) {
        const category = actions[0]?.code ?? 'OTHER';
        this.itemForm.category = category;
        this.itemForm.unit =
          (UNIT_OPTIONS_BY_CATEGORY[category] ?? FALLBACK_UNIT_OPTIONS)[0] ?? 'kg';
      }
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
    const category = this.itemForm.category;
    const unit = this.itemForm.unit;
    const itemToUpdate = this.editingItem();
    const quickAddFromPurchase = this.quickAddFromPurchase();
    this.saving.set(true);
    this.error.set('');
    try {
      const input = {
        name: this.itemForm.name.trim(),
        category,
        variety: category === 'PLANTATION' ? this.itemForm.variety.trim() || null : null,
        unit,
        isReturnable: this.itemForm.isReturnable,
      };
      if (itemToUpdate) {
        await this.service.updateItem(this.farmId(), itemToUpdate.id, {
          ...input,
          isActive: itemToUpdate.isActive,
        });
      } else {
        await this.service.createItem(this.farmId(), input);
      }
      this.itemForm = {
        name: '',
        category,
        variety: '',
        unit,
        isReturnable: false,
      };
      this.showItemForm.set(false);
      this.editingItem.set(null);
      this.closeReturnForm();
      await this.reload();
      if (quickAddFromPurchase) {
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
    this.purchaseLines = [
      ...this.purchaseLines,
      { category: '', itemId: '', quantity: null, unitPrice: null },
    ];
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
        items: lines,
      });
      this.showPurchaseForm.set(false);
      this.purchaseLines = [{ category: '', itemId: '', quantity: null, unitPrice: null }];
      this.purchaseForm = {
        purchaseDate: new Date().toISOString().slice(0, 10),
        supplierName: '',
        invoiceNo: '',
        paymentStatus: 'PAID',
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
        variety: item.variety ?? null,
        unit: item.unit,
        isReturnable: item.isReturnable ?? false,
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