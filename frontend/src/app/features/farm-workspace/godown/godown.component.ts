import { CommonModule } from '@angular/common';
import { Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ConfirmDialogComponent } from '../../../shared/dialogs/confirm-dialog/confirm-dialog.component';
import {
  PullToRefreshDirective,
  type PullToRefreshEvent,
} from '../../../shared/directives/pull-to-refresh.directive';
import { normalizeFarmId } from '../../../shared/utils/farm-id.util';
import { ExportDispatchService } from '../../dashboard/export-dispatch/export-dispatch.service';
import type {
  CreateDispatchBuyerInput,
  DispatchBuyer,
  UpdateDispatchBuyerInput,
} from '../../dashboard/export-dispatch/export-dispatch.service';
import type {
  ContactDeleteTarget,
  GodownItemGroup,
  GodownPurchaseCategoryGroup,
  GodownPurchaseGroup,
  GodownStockGroup,
  GodownTab,
  PurchaseDropdownField,
  PurchaseDropdownPosition,
  PurchaseDropdownState,
} from './godown.models';
import { GodownService } from './godown.service';
import type {
  GodownCategory,
  GodownCategoryOption,
  GodownItem,
  GodownPurchase,
  GodownStock,
  GodownSupplier,
  StockInCategory,
  StockInCatalogOption,
  StockInSelectedItem,
} from './godown.service';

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
  imports: [CommonModule, FormsModule, ConfirmDialogComponent, PullToRefreshDirective],
  templateUrl: './godown.component.html',
  styleUrl: './godown.component.scss',
})
export class GodownComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly service = inject(GodownService);
  private readonly dispatchService = inject(ExportDispatchService);
  private readonly destroyRef = inject(DestroyRef);

  readonly farmId = signal('');
  readonly activeTab = signal<GodownTab>('stock');
  readonly items = signal<GodownItem[]>([]);
  readonly purchases = signal<GodownPurchase[]>([]);
  readonly suppliers = signal<GodownSupplier[]>([]);
  readonly buyers = signal<DispatchBuyer[]>([]);
  readonly buyerLoading = signal(false);
  readonly buyerError = signal('');
  readonly supplierError = signal('');
  readonly editingBuyer = signal<DispatchBuyer | null>(null);
  readonly editingSupplier = signal<GodownSupplier | null>(null);
  readonly contactToDelete = signal<ContactDeleteTarget | null>(null);
  readonly lastPurchaseRates = computed(() => {
    const rates = new Map<string, number>();
    const latestFirst = [...this.purchases()].sort((a, b) =>
      b.purchaseDate.localeCompare(a.purchaseDate) || Number(b.id) - Number(a.id),
    );
    for (const purchase of latestFirst) {
      for (const item of purchase.items) {
        if (!rates.has(item.itemId)) {
          rates.set(item.itemId, item.unitPrice);
        }
      }
    }
    return rates;
  });
  readonly stockInCategories = signal<StockInCategory[]>([]);
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly showItemForm = signal(false);
  readonly showPurchaseForm = signal(false);
  readonly showBuyerForm = signal(false);
  readonly showSupplierForm = signal(false);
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
  readonly openCatalogCategory = signal<GodownCategory | null>(null);
  readonly catalogSearch = signal<Record<string, string>>({});
  readonly activePurchaseDropdown = signal<PurchaseDropdownState | null>(null);
  readonly purchaseDropdownPosition = signal<PurchaseDropdownPosition | null>(null);
  readonly unitDropdownOpen = signal(false);

  private readonly loadedTabs = new Set<GodownTab>();
  private readonly tabRequests = new Map<GodownTab, Promise<void>>();
  private farmRequestId = 0;
  private purchaseFormDataLoaded = false;
  private purchaseFormDataRequest?: Promise<boolean>;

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
    supplierId: '',
    invoiceNo: '',
    paymentStatus: 'PAID' as 'PAID' | 'PENDING',
  };
  buyerForm = {
    companyName: '',
    contactPerson: '',
    contactMobile: '',
    location: '',
  };
  supplierForm = {
    supplierName: '',
    contactPerson: '',
    contactMobile: '',
    location: '',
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
    this.closeUnitDropdown();
    this.itemForm.category = category;
    if (category !== 'PLANTATION') {
      this.itemForm.variety = '';
    }
    const categoryUnits = UNIT_OPTIONS_BY_CATEGORY[category] ?? FALLBACK_UNIT_OPTIONS;
    if (!categoryUnits.includes(this.itemForm.unit)) {
      this.itemForm.unit = categoryUnits[0] ?? FALLBACK_UNIT_OPTIONS[0] ?? 'kg';
    }
  }

  toggleUnitDropdown(): void {
    this.unitDropdownOpen.update((open) => !open);
  }

  selectUnit(unit: string): void {
    this.itemForm.unit = unit;
    this.closeUnitDropdown();
  }

  closeUnitDropdown(): void {
    this.unitDropdownOpen.set(false);
  }

  openAddItemForm(category?: GodownCategory): void {
    this.error.set('');
    this.closeUnitDropdown();
    this.editingItem.set(null);
    this.closeReturnForm();
    this.itemForm = {
      ...this.itemForm,
      name: '',
      variety: '',
      isReturnable: false,
      category: category ?? this.itemForm.category,
    };
    this.onItemCategoryChange(this.itemForm.category);
    this.showItemForm.set(true);
  }

  openEditItemForm(item: GodownItem): void {
    this.error.set('');
    this.closeUnitDropdown();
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
    this.closeUnitDropdown();
    this.showItemForm.set(false);
    this.editingItem.set(null);
    this.error.set('');
    this.closeReturnForm();
  }

  catalogOptionsFor(category: StockInCategory | undefined): StockInCatalogOption[] {
    if (!category) return [];
    const search = (this.catalogSearch()[category.category] ?? '').trim().toLocaleLowerCase();
    return category.catalogOptions.filter((option) =>
      !search || option.name.toLocaleLowerCase().includes(search),
    );
  }

  selectedCatalogCount(category: StockInCategory | undefined): number {
    return category?.catalogOptions.filter((option) => option.isSelected).length ?? 0;
  }

  stockInCategory(category: GodownCategory): StockInCategory | undefined {
    return this.stockInCategories().find((item) => item.category === category);
  }

  setCatalogSearch(category: GodownCategory, value: string): void {
    this.catalogSearch.update((search) => ({ ...search, [category]: value }));
  }

  toggleCatalogDropdown(category: GodownCategory, event: Event): void {
    event.stopPropagation();
    this.openCatalogCategory.update((current) => current === category ? null : category);
  }

  async toggleCatalogOption(
    option: StockInCatalogOption,
    event: Event,
  ): Promise<void> {
    event.stopPropagation();
    const checked = (event.target as HTMLInputElement).checked;
    if (!checked && option.isLocked) return;
    this.saving.set(true);
    this.error.set('');
    try {
      await this.service.toggleCatalogItem(this.farmId(), option.catalogItemId, checked);
      await this.reload(false);
    } catch (error) {
      await this.reload(false);
      this.error.set(error instanceof Error ? error.message : 'Catalog item could not be updated.');
    } finally {
      this.saving.set(false);
    }
  }

  async removeSelectedItem(item: StockInSelectedItem, category: GodownCategory): Promise<void> {
    if (!item.canRemove || this.saving()) return;
    const categoryItems = this.stockInCategory(category)?.selectedItems ?? [];
    const removedIndex = categoryItems.findIndex((selectedItem) => selectedItem.itemId === item.itemId);
    let scrollTargetItemId: string | undefined;
    if (removedIndex > 0) {
      scrollTargetItemId = categoryItems[removedIndex - 1]?.itemId;
    } else if (removedIndex === 0) {
      scrollTargetItemId = categoryItems[1]?.itemId;
    }
    this.saving.set(true);
    this.error.set('');
    try {
      if (item.catalogItemId) {
        await this.service.toggleCatalogItem(this.farmId(), item.catalogItemId, false);
      } else {
        await this.service.deleteItem(this.farmId(), item.itemId);
        this.purchaseFormDataLoaded = false;
      }
      await this.reload();
      if (scrollTargetItemId) {
        this.scrollToStockItem(scrollTargetItemId);
      }
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Item could not be removed.');
    } finally {
      this.saving.set(false);
    }
  }

  itemLabel(item: { name?: string; itemName?: string; variety?: string | null }): string {
    const name = item.name ?? item.itemName ?? '';
    return item.variety ? `${name} (${item.variety})` : name;
  }

  get contactDeleteMessage(): string {
    const target = this.contactToDelete();
    if (target?.type === 'buyer') {
      return `Permanently delete "${target.buyer.company_name}"? Existing dispatch records will keep their saved details.`;
    }
    if (target?.type === 'supplier') {
      return `Permanently delete "${target.supplier.supplierName}"? Existing purchase bills will keep their saved supplier name.`;
    }
    return '';
  }

  openBuyerForm(buyer?: DispatchBuyer): void {
    this.buyerError.set('');
    this.editingBuyer.set(buyer ?? null);
    this.buyerForm = {
      companyName: buyer?.company_name ?? '',
      contactPerson: buyer?.contact_person ?? '',
      contactMobile: buyer?.contact_mobile ?? '',
      location: buyer?.location ?? '',
    };
    this.showBuyerForm.set(true);
  }

  closeBuyerForm(): void {
    if (!this.saving()) {
      this.showBuyerForm.set(false);
      this.editingBuyer.set(null);
    }
  }

  async saveBuyer(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    this.buyerError.set('');
    this.saving.set(true);
    const input: UpdateDispatchBuyerInput = {
      companyName: this.buyerForm.companyName.trim(),
      contactPerson: this.buyerForm.contactPerson.trim(),
      contactMobile: this.buyerForm.contactMobile.trim() || null,
      location: this.buyerForm.location.trim(),
    };
    try {
      const currentBuyer = this.editingBuyer();
      const buyer = currentBuyer
        ? await this.dispatchService.updateDispatchBuyer(currentBuyer.id, input)
        : await this.dispatchService.createDispatchBuyer({
          ...input,
          farmId: this.farmId(),
        } satisfies CreateDispatchBuyerInput);
      this.buyers.update((buyers) => [
        buyer,
        ...buyers.filter((item) => item.id !== buyer.id),
      ].sort((a, b) => a.company_name.localeCompare(b.company_name)));
      this.showBuyerForm.set(false);
      this.editingBuyer.set(null);
    } catch (error) {
      this.buyerError.set(error instanceof Error ? error.message : 'Buyer could not be saved.');
    } finally {
      this.saving.set(false);
    }
  }

  openSupplierForm(supplier?: GodownSupplier): void {
    this.closePurchaseDropdown();
    this.supplierError.set('');
    this.editingSupplier.set(supplier ?? null);
    this.supplierForm = {
      supplierName: supplier?.supplierName ?? '',
      contactPerson: supplier?.contactPerson ?? '',
      contactMobile: supplier?.contactMobile ?? '',
      location: supplier?.location ?? '',
    };
    this.showSupplierForm.set(true);
  }

  closeSupplierForm(): void {
    if (!this.saving()) {
      this.showSupplierForm.set(false);
      this.editingSupplier.set(null);
    }
  }

  async saveSupplier(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    this.supplierError.set('');
    this.saving.set(true);
    try {
      const input = {
        supplierName: this.supplierForm.supplierName.trim(),
        contactPerson: this.supplierForm.contactPerson.trim() || null,
        contactMobile: this.supplierForm.contactMobile.trim() || null,
        location: this.supplierForm.location.trim() || null,
      };
      const currentSupplier = this.editingSupplier();
      const supplier = currentSupplier
        ? await this.service.updateSupplier(this.farmId(), currentSupplier.id, input)
        : await this.service.createSupplier(this.farmId(), input);
      this.suppliers.update((suppliers) => [
        supplier,
        ...suppliers.filter((item) => item.id !== supplier.id),
      ].sort((a, b) => a.supplierName.localeCompare(b.supplierName)));
      if (this.showPurchaseForm()) {
        this.purchaseForm.supplierId = supplier.id;
      }
      this.showSupplierForm.set(false);
      this.editingSupplier.set(null);
    } catch (error) {
      this.supplierError.set(error instanceof Error ? error.message : 'Supplier could not be saved.');
    } finally {
      this.saving.set(false);
    }
  }

  requestContactDelete(target: ContactDeleteTarget): void {
    if (this.saving()) return;
    if (target.type === 'buyer') this.buyerError.set('');
    else this.supplierError.set('');
    this.contactToDelete.set(target);
  }

  cancelContactDelete(): void {
    if (!this.saving()) this.contactToDelete.set(null);
  }

  async confirmContactDelete(): Promise<void> {
    const target = this.contactToDelete();
    if (!target || this.saving()) return;
    this.saving.set(true);
    try {
      if (target.type === 'buyer') {
        await this.dispatchService.deleteDispatchBuyer(target.buyer.id);
        this.buyers.update((buyers) => buyers.filter((buyer) => buyer.id !== target.buyer.id));
      } else {
        await this.service.deleteSupplier(this.farmId(), target.supplier.id);
        this.suppliers.update((suppliers) =>
          suppliers.filter((supplier) => supplier.id !== target.supplier.id),
        );
      }
      this.contactToDelete.set(null);
    } catch (error) {
      if (target.type === 'buyer') {
        this.buyerError.set(error instanceof Error ? error.message : 'Buyer could not be deleted.');
      } else {
        this.supplierError.set(error instanceof Error ? error.message : 'Supplier could not be deleted.');
      }
      this.contactToDelete.set(null);
    } finally {
      this.saving.set(false);
    }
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
        if (this.farmId() !== farmId) {
          this.resetForFarm(farmId);
        }
        void this.loadTab('stock');
      });
  }

  async selectTab(tab: GodownTab): Promise<void> {
    this.activeTab.set(tab);
    this.error.set('');
    this.loading.set(tab !== 'buyers' && !this.loadedTabs.has(tab));
    await this.loadTab(tab);
  }

  get stockGroups(): GodownStockGroup[] {
    return this.stockInCategories().map((category) => ({
      category: category.category,
      label: category.label,
      stocks: [],
    }));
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
    return this.stockInCategories().reduce(
      (sum, category) => sum + category.selectedItems.reduce(
        (categorySum, item) => categorySum + item.stockValue,
        0,
      ),
      0,
    );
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

  lastPurchasedRate(itemId: string): number | null {
    return this.lastPurchaseRates().get(itemId) ?? null;
  }

  purchaseItemsForLine(lineIndex: number): GodownItem[] {
    const line = this.purchaseLines[lineIndex];
    if (!line?.category) return [];

    return this.purchaseItemsForCategory(line.category).filter((item) =>
      item.id === line.itemId ||
      !this.purchaseLines.some((other, otherIndex) => otherIndex !== lineIndex && other.itemId === item.id),
    );
  }

  canAddPurchaseLine(): boolean {
    const category = this.purchaseLines[0]?.category;
    return !!category && this.purchaseLines.length < this.purchaseItemsForCategory(category).length;
  }

  isPurchaseDropdownOpen(lineIndex: number, field: PurchaseDropdownField): boolean {
    const active = this.activePurchaseDropdown();
    return active?.lineIndex === lineIndex && active.field === field;
  }

  selectedPurchaseCategoryLabel(lineIndex: number): string {
    const category = this.purchaseLines[lineIndex]?.category;
    return category
      ? this.categories().find((option) => option.value === category)?.label ?? this.categoryLabel(category)
      : 'Choose a category';
  }

  selectedPurchaseItemLabel(lineIndex: number): string {
    const line = this.purchaseLines[lineIndex];
    if (!line?.category) {
      return 'Choose category first';
    }
    const item = this.purchaseItemsForCategory(line.category).find((candidate) => candidate.id === line.itemId);
    return item ? `${this.itemLabel(item)} · ${item.unit}` : 'Choose an item';
  }

  selectedPurchaseSupplierLabel(): string {
    return this.suppliers().find((supplier) => supplier.id === this.purchaseForm.supplierId)
      ?.supplierName ?? 'Choose a saved supplier';
  }

  togglePurchaseDropdown(lineIndex: number, field: PurchaseDropdownField, event: Event): void {
    if (this.isPurchaseDropdownOpen(lineIndex, field)) {
      this.closePurchaseDropdown();
      return;
    }

    const line = field === 'item' ? this.purchaseLines[lineIndex] : null;
    if (field === 'item' && (!line || !line.category)) {
      return;
    }

    const trigger = event.currentTarget as HTMLElement;
    const rect = trigger.getBoundingClientRect();
    const viewportPadding = 12;
    const optionCount = field === 'supplier'
      ? this.suppliers().length + 1
      : this.purchaseItemsForLine(lineIndex).length + 1;
    const desiredHeight = Math.min(optionCount * 56 + 8, window.innerHeight * 0.55, 360);
    const spaceBelow = window.innerHeight - rect.bottom - viewportPadding;
    const spaceAbove = rect.top - viewportPadding;
    const opensAbove = spaceBelow < Math.min(desiredHeight, 180) && spaceAbove > spaceBelow;
    const maxHeight = Math.max(96, Math.min(desiredHeight, opensAbove ? spaceAbove : spaceBelow));
    const width = Math.min(Math.max(rect.width, 200), window.innerWidth - viewportPadding * 2);
    const left = Math.min(
      Math.max(viewportPadding, rect.left + (rect.width - width) / 2),
      window.innerWidth - width - viewportPadding,
    );
    const top = opensAbove
      ? Math.max(viewportPadding, rect.top - maxHeight - 4)
      : Math.min(rect.bottom + 4, window.innerHeight - maxHeight - viewportPadding);

    this.purchaseDropdownPosition.set({ top, left, width, maxHeight });
    this.activePurchaseDropdown.set({ lineIndex, field });
  }

  closePurchaseDropdown(): void {
    this.activePurchaseDropdown.set(null);
    this.purchaseDropdownPosition.set(null);
  }

  selectPurchaseItem(lineIndex: number, itemId: string): void {
    const line = this.purchaseLines[lineIndex];
    if (!line?.category) return;
    if (
      itemId &&
      this.purchaseLines.some((other, otherIndex) => otherIndex !== lineIndex && other.itemId === itemId)
    ) {
      this.error.set('Each item can only appear once in a purchase bill.');
      this.closePurchaseDropdown();
      return;
    }
    line.itemId = itemId;
    this.closePurchaseDropdown();
  }

  selectPurchaseSupplier(supplierId: string): void {
    if (supplierId && !this.suppliers().some((supplier) => supplier.id === supplierId)) {
      return;
    }
    this.purchaseForm.supplierId = supplierId;
    this.closePurchaseDropdown();
  }

  get inactiveItems(): GodownItem[] {
    return this.items().filter((item) => !item.isActive);
  }

  get activeItemGroups(): GodownItemGroup[] {
    return this.groupItemsByCategory(this.activeItems, true);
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

  private groupItemsByCategory(items: GodownItem[], includeEmpty = false): GodownItemGroup[] {
    const groups = new Map<GodownCategory, GodownItemGroup>();
    if (includeEmpty) {
      for (const category of this.categories()) {
        groups.set(category.value, {
          category: category.value,
          label: category.label,
          items: [],
        });
      }
    }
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

  allStockCategoriesExpanded(): boolean {
    return this.stockGroups.every((group) => !this.isStockCategoryCollapsed(group.category));
  }

  toggleAllStockCategories(): void {
    if (this.allStockCategoriesExpanded()) {
      this.collapseAllStockCategories();
    } else {
      this.expandAllStockCategories();
    }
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

  stockPercent(stock: Pick<GodownStock, 'purchasedQty' | 'availableQty'>): number {
    return stock.purchasedQty > 0
      ? Math.min(100, Math.max(0, (stock.availableQty / stock.purchasedQty) * 100))
      : 0;
  }

  async buyMoreForItem(itemId: string, category: GodownCategory): Promise<void> {
    this.closePurchaseDropdown();
    this.activeTab.set('purchases');
    this.loading.set(!this.loadedTabs.has('purchases'));
    this.purchaseLines = [{
      category,
      itemId,
      quantity: null,
      unitPrice: null,
    }];
    await Promise.all([
      this.loadTab('purchases'),
      this.loadPurchaseFormData(),
    ]);
    if (this.purchaseFormDataLoaded) {
      this.showPurchaseForm.set(true);
    }
  }

  private scrollToStockItem(itemId: string): void {
    requestAnimationFrame(() => {
      document
        .getElementById(`godown-stock-item-${itemId}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }

  closePurchaseForm(): void {
    if (!this.saving()) {
      this.closePurchaseDropdown();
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

  private resetForFarm(farmId: string): void {
    this.farmRequestId += 1;
    this.farmId.set(farmId);
    this.activeTab.set('stock');
    this.loadedTabs.clear();
    this.tabRequests.clear();
    this.purchaseFormDataLoaded = false;
    this.purchaseFormDataRequest = undefined;
    this.items.set([]);
    this.purchases.set([]);
    this.suppliers.set([]);
    this.buyers.set([]);
    this.categories.set([]);
    this.stockInCategories.set([]);
    this.loading.set(true);
    this.buyerLoading.set(false);
    this.error.set('');
    this.buyerError.set('');
    this.supplierError.set('');
    this.showPurchaseForm.set(false);
  }

  private async loadTab(
    tab: GodownTab,
    force = false,
    showLoading = true,
  ): Promise<void> {
    const farmId = this.farmId();
    if (!farmId) {
      return;
    }
    if (force) {
      this.loadedTabs.delete(tab);
    }
    if (this.loadedTabs.has(tab)) {
      if (this.activeTab() === tab) {
        this.loading.set(false);
      }
      return;
    }
    const existingRequest = this.tabRequests.get(tab);
    if (existingRequest) {
      await existingRequest;
      return;
    }

    const requestId = this.farmRequestId;
    const isCurrentFarm = (): boolean =>
      this.farmId() === farmId && this.farmRequestId === requestId;
    if (tab === 'buyers') {
      this.buyerLoading.set(true);
      this.buyerError.set('');
    } else if (tab === 'suppliers') {
      this.supplierError.set('');
    } else {
      this.error.set('');
    }
    if (showLoading && this.activeTab() === tab && tab !== 'buyers') {
      this.loading.set(true);
    }

    const request = (async (): Promise<void> => {
      try {
        switch (tab) {
          case 'stock': {
            const overview = await this.service.getStockInOverview(farmId);
            if (!isCurrentFarm()) return;
            this.applyStockInOverview(overview);
            break;
          }
          case 'purchases': {
            const purchases = await this.service.getPurchases(farmId);
            if (!isCurrentFarm()) return;
            this.purchases.set(purchases);
            break;
          }
          case 'buyers': {
            const buyers = await this.dispatchService.getDispatchBuyers(farmId);
            if (!isCurrentFarm()) return;
            this.buyers.set(buyers);
            break;
          }
          case 'suppliers': {
            const suppliers = await this.service.getSuppliers(farmId);
            if (!isCurrentFarm()) return;
            this.suppliers.set(suppliers);
            break;
          }
        }
        if (isCurrentFarm()) {
          this.loadedTabs.add(tab);
        }
      } catch (error) {
        if (isCurrentFarm()) {
          const message = error instanceof Error ? error.message : `Could not load ${tab}.`;
          if (tab === 'buyers') {
            this.buyerError.set(message);
          } else if (tab === 'suppliers') {
            this.supplierError.set(message);
          } else {
            this.error.set(message);
          }
        }
      } finally {
        if (isCurrentFarm()) {
          if (tab === 'buyers') {
            this.buyerLoading.set(false);
          }
          if (showLoading && this.activeTab() === tab) {
            this.loading.set(false);
          }
        }
        if (isCurrentFarm()) {
          this.tabRequests.delete(tab);
        }
      }
    })();
    this.tabRequests.set(tab, request);
    await request;
  }

  private async loadPurchaseFormData(): Promise<boolean> {
    if (this.purchaseFormDataLoaded) {
      return true;
    }
    if (this.purchaseFormDataRequest) {
      return this.purchaseFormDataRequest;
    }
    const farmId = this.farmId();
    if (!farmId) {
      return false;
    }

    const requestId = this.farmRequestId;
    const isCurrentFarm = (): boolean =>
      this.farmId() === farmId && this.farmRequestId === requestId;
    const request = (async (): Promise<boolean> => {
      try {
        const data = await this.service.getPurchaseFormData(farmId);
        if (!isCurrentFarm()) {
          return false;
        }
        this.items.set(data.godownItems);
        this.suppliers.set(data.godownSuppliers);
        this.loadedTabs.add('suppliers');
        this.purchaseFormDataLoaded = true;
        return true;
      } catch (error) {
        if (isCurrentFarm()) {
          this.error.set(
            error instanceof Error ? error.message : 'Purchase form data could not be loaded.',
          );
        }
        return false;
      } finally {
        if (isCurrentFarm()) {
          this.purchaseFormDataRequest = undefined;
        }
      }
    })();
    this.purchaseFormDataRequest = request;
    return request;
  }

  private applyStockInOverview(overview: StockInCategory[]): void {
    const categories: GodownCategoryOption[] = overview.map((category) => ({
      value: category.category,
      label: category.label,
    }));
    this.categories.set(categories);
    this.stockInCategories.set(overview);
    if (!categories.some((category) => category.value === this.itemForm.category)) {
      const category = categories.find((option) => option.value !== 'OTHER')?.value ?? 'OTHER';
      this.itemForm.category = category;
      this.itemForm.unit =
        (UNIT_OPTIONS_BY_CATEGORY[category] ?? FALLBACK_UNIT_OPTIONS)[0] ?? 'kg';
    }
  }

  async reload(showLoading = true): Promise<void> {
    await this.loadTab(this.activeTab(), true, showLoading);
  }

  refreshActiveTab(event: PullToRefreshEvent): void {
    void this.reload(false).finally(event.complete);
  }

  async saveItem(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    this.closeUnitDropdown();
    const category = this.itemForm.category;
    const unit = this.itemForm.unit;
    this.saving.set(true);
    this.error.set('');
    try {
      await this.service.addCustomItem(this.farmId(), {
        category,
        name: this.itemForm.name.trim(),
        unit,
        itemType: this.itemForm.isReturnable ? 'RETURNABLE' : 'CONSUMABLE',
      });
      this.itemForm = {
        name: '',
        category,
        variety: '',
        unit,
        isReturnable: false,
      };
      this.purchaseFormDataLoaded = false;
      this.showItemForm.set(false);
      this.closeReturnForm();
      await this.reload();
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Item could not be saved.');
    } finally {
      this.saving.set(false);
    }
  }

  addPurchaseLine(): void {
    if (!this.canAddPurchaseLine()) return;
    this.purchaseLines = [
      ...this.purchaseLines,
      {
        category: this.purchaseLines[0]?.category ?? '',
        itemId: '',
        quantity: null,
        unitPrice: null,
      },
    ];
  }

  removePurchaseLine(index: number): void {
    if (this.purchaseLines.length > 1) {
      this.closePurchaseDropdown();
      this.purchaseLines = this.purchaseLines.filter((_, lineIndex) => lineIndex !== index);
    }
  }

  async savePurchase(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const supplier = this.suppliers().find((item) => item.id === this.purchaseForm.supplierId);
    if (!supplier) {
      this.error.set('Choose a saved supplier before saving the purchase bill.');
      return;
    }
    const selectedItemIds = this.purchaseLines.map((line) => line.itemId).filter(Boolean);
    if (new Set(selectedItemIds).size !== selectedItemIds.length) {
      this.error.set('Each item can only appear once in a purchase bill.');
      return;
    }

    const lines = this.purchaseLines.map((line) => ({
      itemId: line.itemId,
      quantity: Number(line.quantity),
      unitPrice: Number(line.unitPrice),
    }));
    if (lines.some((line) => !line.itemId || line.quantity <= 0 || line.unitPrice < 0)) {
      this.error.set('Select an item and enter a positive quantity and valid rate for every row.');
      return;
    }
    const purchasedItemId = this.purchaseLines[0]?.itemId;
    this.saving.set(true);
    this.error.set('');
    try {
      await this.service.createPurchase({
        farmId: this.farmId(),
        purchaseDate: this.purchaseForm.purchaseDate,
        supplierId: supplier.id,
        paymentStatus: this.purchaseForm.paymentStatus,
        invoiceNo: this.purchaseForm.invoiceNo.trim() || null,
        items: lines,
      });
      this.closePurchaseDropdown();
      this.showPurchaseForm.set(false);
      this.activeTab.set('stock');
      this.loadedTabs.delete('purchases');
      this.purchaseFormDataLoaded = false;
      this.purchaseLines = [{ category: '', itemId: '', quantity: null, unitPrice: null }];
      this.purchaseForm = {
        purchaseDate: new Date().toISOString().slice(0, 10),
        supplierId: '',
        invoiceNo: '',
        paymentStatus: 'PAID',
      };
      await this.reload();
      if (purchasedItemId) {
        this.scrollToStockItem(purchasedItemId);
      }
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