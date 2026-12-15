import { CommonModule } from '@angular/common';
import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { FormArray, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { NotificationService } from '../../core/notifications/notification.service';
import { SmartTitleCasePipe } from '../../shared/pipes/smart-title-case.pipe';
import { getTodayDate } from '../../shared/utils/local-date.util';
import { GodownService, GodownStock } from '../farm-workspace/godown/godown.service';
import {
  CreateExportDispatchInput,
  DispatchBuyer,
  DispatchPaymentStatus,
  ExportDispatch,
  ExportDispatchService,
  GroupedStockItem,
  HarvestBatch,
} from './export-dispatch.service';

type ExportTab = 'stock' | 'dispatches';

interface StockGradeGroup {
  key: string;
  gradeName: string;
  totalRemainingBoxes: number;
  totalRemainingWeightKg: number;
  batches: HarvestBatch[];
}

interface StockCropGroup {
  key: string;
  cropName: string;
  totalRemainingBoxes: number;
  totalRemainingWeightKg: number;
  grades: StockGradeGroup[];
}

interface StockCropGroupBuilder {
  key: string;
  cropName: string;
  grades: Map<string, StockGradeGroup>;
}

type DispatchDisplayStatus = 'PAID' | 'PARTIAL' | 'UNPAID';

interface DispatchRecordView {
  record: ExportDispatch;
  id: string;
  dispatchDate: string;
  status: DispatchDisplayStatus;
  boxes: number;
  weightKg: number;
  totalAmount: number;
  receivedAmount: number;
  dueAmount: number;
}

interface CompanyDispatchGroup {
  key: string;
  companyName: string;
  contactSummary: string;
  totalBoxes: number;
  totalKg: number;
  totalAmount: number;
  totalReceived: number;
  totalDue: number;
  dispatchCount: number;
  dispatches: DispatchRecordView[];
}

interface DropdownPosition {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
}

type DispatchItemForm = FormGroup<{
  stockGroupKey: FormControl<string>;
  boxesSold: FormControl<number>;
  weightKg: FormControl<number>;
  ratePerKg: FormControl<number>;
}>;

@Component({
  selector: 'app-export-dispatch',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, SmartTitleCasePipe],
  templateUrl: './export-dispatch.component.html',
  styleUrl: './export-dispatch.component.scss',
})
export class ExportDispatchComponent implements OnInit {
  readonly farmId = input.required<string>();
  readonly readOnly = input(false, { alias: 'readonly' });

  private readonly exportService = inject(ExportDispatchService);
  private readonly notifications = inject(NotificationService);
  private readonly godownService = inject(GodownService);
  private loadRequestId = 0;

  protected readonly activeTab = signal<ExportTab>('stock');
  protected readonly loading = signal(true);
  protected readonly busy = signal(false);
  protected readonly todayIsoDate = getTodayDate();
  protected readonly dispatchModalOpen = signal(false);
  protected readonly paymentEditId = signal<string | null>(null);
  protected readonly errorMessage = signal('');
  protected readonly buyers = signal<DispatchBuyer[]>([]);
  protected readonly buyerDropdownOpen = signal(false);
  protected readonly buyerDropdownPosition = signal<DropdownPosition | null>(null);
  protected readonly paymentStatusDropdownOpen = signal(false);
  protected readonly paymentStatusDropdownPosition = signal<DropdownPosition | null>(null);
  protected readonly paymentStatusOptions: { value: DispatchPaymentStatus; label: string }[] = [
    { value: 'PENDING', label: 'Pending' },
    { value: 'PARTIAL', label: 'Partial' },
    { value: 'PAID', label: 'Paid' },
  ];
  protected readonly packagingStock = signal<GodownStock[]>([]);
  protected readonly batches = signal<HarvestBatch[]>([]);
  protected readonly availableStockGroups = signal<GroupedStockItem[]>([]);
  protected readonly dispatches = signal<ExportDispatch[]>([]);
  protected readonly companyDispatchGroups = computed<CompanyDispatchGroup[]>(() => {
    const groups = new Map<string, CompanyDispatchGroup>();
    const newestFirst = [...this.dispatches()].sort((left, right) =>
      right.dispatch_date.localeCompare(left.dispatch_date) ||
      right.created_at.localeCompare(left.created_at) ||
      right.id.localeCompare(left.id),
    );

    for (const dispatch of newestFirst) {
      const key = dispatch.company_name.trim().toLowerCase();
      let group = groups.get(key);
      if (!group) {
        group = {
          key,
          companyName: dispatch.company_name.trim(),
          contactSummary: this.contactSummary(dispatch),
          totalBoxes: 0,
          totalKg: 0,
          totalAmount: 0,
          totalReceived: 0,
          totalDue: 0,
          dispatchCount: 0,
          dispatches: [],
        };
        groups.set(key, group);
      }

      const dueAmount = Math.max(0, dispatch.total_amount - dispatch.amount_received);
      group.totalBoxes += dispatch.total_boxes;
      group.totalKg += dispatch.total_weight_kg;
      group.totalAmount += dispatch.total_amount;
      group.totalReceived += dispatch.amount_received;
      group.totalDue += dueAmount;
      group.dispatches.push({
        record: dispatch,
        id: dispatch.id,
        dispatchDate: dispatch.dispatch_date,
        status: dispatch.payment_status === 'PENDING' ? 'UNPAID' : dispatch.payment_status,
        boxes: dispatch.total_boxes,
        weightKg: dispatch.total_weight_kg,
        totalAmount: dispatch.total_amount,
        receivedAmount: dispatch.amount_received,
        dueAmount,
      });
    }

    return [...groups.values()].map((group) => ({
      ...group,
      dispatchCount: group.dispatches.length,
    }));
  });
  protected readonly expandedStockCrops = signal<Set<string>>(new Set());
  protected readonly stockGroups = computed(() => {
    const groups = new Map<string, StockCropGroupBuilder>();
    for (const batch of this.batches()) {
      const gradeName = this.supportedGradeName(batch.grade_name);
      if (!gradeName) {
        continue;
      }
      const cropName = batch.crop_name.trim().replace(/\s+/g, ' ');
      const cropKey = this.normalizeCropName(cropName);
      let cropGroup = groups.get(cropKey);
      if (!cropGroup) {
        cropGroup = { key: cropKey, cropName, grades: new Map() };
        groups.set(cropKey, cropGroup);
      }

      const gradeKey = gradeName.toLowerCase();
      let gradeGroup = cropGroup.grades.get(gradeKey);
      if (!gradeGroup) {
        gradeGroup = {
          key: gradeKey,
          gradeName,
          totalRemainingBoxes: 0,
          totalRemainingWeightKg: 0,
          batches: [],
        };
        cropGroup.grades.set(gradeKey, gradeGroup);
      }
      gradeGroup.totalRemainingBoxes += batch.remaining_boxes;
      gradeGroup.totalRemainingWeightKg += batch.remaining_weight_kg;
      gradeGroup.batches.push(batch);
    }
    return [...groups.values()]
      .map<StockCropGroup>((group) => {
        const grades = [...group.grades.values()]
          .filter((grade) => grade.totalRemainingBoxes > 0)
          .sort((a, b) =>
            a.gradeName.localeCompare(b.gradeName, undefined, { numeric: true, sensitivity: 'base' }),
          );
        return {
          key: group.key,
          cropName: group.cropName,
          grades,
          totalRemainingBoxes: grades.reduce((total, grade) => total + grade.totalRemainingBoxes, 0),
          totalRemainingWeightKg: grades.reduce((total, grade) => total + grade.totalRemainingWeightKg, 0),
        };
      })
      .filter((group) => group.grades.length > 0)
      .sort((a, b) => a.cropName.localeCompare(b.cropName, undefined, { sensitivity: 'base' }));
  });
  protected readonly availableBoxes = computed(() =>
    this.availableStockGroups().reduce((total, group) => total + group.totalRemainingBoxes, 0),
  );
  protected readonly availableWeight = computed(() =>
    this.availableStockGroups().reduce((total, group) => total + group.totalRemainingWeightKg, 0),
  );
  protected readonly totalDispatched = computed(() =>
    this.dispatches().reduce((total, dispatch) => total + dispatch.total_amount, 0),
  );
  protected readonly totalReceivedAmount = computed(() =>
    this.dispatches().reduce((total, dispatch) => total + dispatch.amount_received, 0),
  );
  protected readonly pendingPayment = computed(() =>
    this.dispatches().reduce(
      (total, dispatch) => total + Math.max(0, dispatch.total_amount - dispatch.amount_received),
      0,
    ),
  );

  protected readonly dispatchForm = new FormGroup({
    dispatchDate: new FormControl(getTodayDate(), { nonNullable: true, validators: [Validators.required] }),
    buyerId: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    paymentStatus: new FormControl<DispatchPaymentStatus>('PENDING', { nonNullable: true }),
    amountReceived: new FormControl(0, { nonNullable: true, validators: [Validators.required, Validators.min(0)] }),
    packagingItemId: new FormControl('', { nonNullable: true }),
    packagingQuantity: new FormControl<number | null>(null),
    notes: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(2000)] }),
    items: new FormArray<DispatchItemForm>([]),
  });

  protected readonly paymentForm = new FormGroup({
    amountReceived: new FormControl<number | null>(null, { validators: [Validators.required, Validators.min(0)] }),
    paymentStatus: new FormControl<DispatchPaymentStatus>('PENDING', { nonNullable: true }),
  });

  ngOnInit(): void {
    void this.loadData();
    void this.loadPackagingStock();
  }

  protected get dispatchItems(): FormArray<DispatchItemForm> {
    return this.dispatchForm.controls.items;
  }

  protected selectTab(tab: ExportTab): void {
    this.activeTab.set(tab);
    this.errorMessage.set('');
  }

  protected selectedBuyer(): DispatchBuyer | null {
    const buyerId = this.dispatchForm.controls.buyerId.value;
    return this.buyers().find((buyer) => buyer.id === buyerId) ?? null;
  }

  protected selectedBuyerLabel(): string {
    const buyer = this.selectedBuyer();
    return buyer ? `${buyer.company_name} — ${buyer.location}` : 'Select a saved company';
  }

  protected toggleBuyerDropdown(event: Event): void {
    if (this.busy() || !this.buyers().length) {
      return;
    }
    if (this.buyerDropdownOpen()) {
      this.closeBuyerDropdown();
      return;
    }

    this.closePaymentStatusDropdown();
    this.buyerDropdownPosition.set(
      this.dropdownPosition(event.currentTarget as HTMLElement, this.buyers().length + 1),
    );
    this.buyerDropdownOpen.set(true);
  }

  protected togglePaymentStatusDropdown(event: Event): void {
    if (this.busy()) {
      return;
    }
    if (this.paymentStatusDropdownOpen()) {
      this.closePaymentStatusDropdown();
      return;
    }

    this.closeBuyerDropdown();
    this.paymentStatusDropdownPosition.set(
      this.dropdownPosition(
        event.currentTarget as HTMLElement,
        this.paymentStatusOptions.length,
        window.innerWidth <= 640,
      ),
    );
    this.paymentStatusDropdownOpen.set(true);
  }

  protected selectDispatchPaymentStatus(
    status: DispatchPaymentStatus,
    amountInput?: HTMLInputElement,
  ): void {
    const control = this.dispatchForm.controls.paymentStatus;
    const changed = control.value !== status;
    control.setValue(status);
    control.markAsTouched();
    this.closePaymentStatusDropdown();
    if (changed) {
      this.onDispatchPaymentStatusChange(amountInput);
    }
  }

  protected closePaymentStatusDropdown(): void {
    this.paymentStatusDropdownOpen.set(false);
    this.paymentStatusDropdownPosition.set(null);
  }

  protected paymentStatusLabel(): string {
    return this.paymentStatusOptions.find(
      (option) => option.value === this.dispatchForm.controls.paymentStatus.value,
    )?.label ?? 'Pending';
  }

  private dropdownPosition(
    trigger: HTMLElement,
    optionCount: number,
    preferAbove = false,
  ): DropdownPosition {
    const rect = trigger.getBoundingClientRect();
    const viewportPadding = 12;
    const desiredHeight = Math.min(optionCount * 56 + 8, window.innerHeight * 0.55, 360);
    const spaceBelow = window.innerHeight - rect.bottom - viewportPadding;
    const spaceAbove = rect.top - viewportPadding;
    const opensAbove = spaceAbove >= Math.min(desiredHeight, 180) &&
      (preferAbove || (spaceBelow < Math.min(desiredHeight, 180) && spaceAbove > spaceBelow));
    const maxHeight = Math.max(96, Math.min(desiredHeight, opensAbove ? spaceAbove : spaceBelow));
    const width = Math.min(Math.max(rect.width, 200), window.innerWidth - viewportPadding * 2);
    const left = Math.min(
      Math.max(viewportPadding, rect.left + (rect.width - width) / 2),
      window.innerWidth - width - viewportPadding,
    );
    const top = opensAbove
      ? Math.max(viewportPadding, rect.top - maxHeight - 4)
      : Math.min(rect.bottom + 4, window.innerHeight - maxHeight - viewportPadding);

    return { top, left, width, maxHeight };
  }

  protected selectBuyer(buyerId: string): void {
    if (buyerId && !this.buyers().some((buyer) => buyer.id === buyerId)) {
      return;
    }
    this.dispatchForm.controls.buyerId.setValue(buyerId);
    this.dispatchForm.controls.buyerId.markAsTouched();
    this.closeBuyerDropdown();
  }

  protected closeBuyerDropdown(): void {
    this.buyerDropdownOpen.set(false);
    this.buyerDropdownPosition.set(null);
  }

  protected openDispatchModal(): void {
    if (this.readOnly()) {
      return;
    }
    this.closeBuyerDropdown();
    this.closePaymentStatusDropdown();
    this.clearMessages();
    this.dispatchForm.reset({
      dispatchDate: getTodayDate(),
      buyerId: '',
      paymentStatus: 'PENDING',
      amountReceived: 0,
      packagingItemId: '',
      packagingQuantity: null,
      notes: '',
    });
    this.dispatchItems.clear();
    this.addDispatchItem();
    this.dispatchModalOpen.set(true);
  }

  protected closeDispatchModal(): void {
    if (this.busy()) {
      return;
    }
    this.closeBuyerDropdown();
    this.closePaymentStatusDropdown();
    this.dispatchModalOpen.set(false);
    this.clearMessages();
  }

  protected addDispatchItem(): void {
    if (this.readOnly()) {
      return;
    }
    this.dispatchItems.push(new FormGroup({
      stockGroupKey: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
      boxesSold: new FormControl(1, { nonNullable: true, validators: [Validators.required, Validators.min(1)] }),
      weightKg: new FormControl(0, { nonNullable: true, validators: [Validators.required, Validators.min(0.01)] }),
      ratePerKg: new FormControl(0, { nonNullable: true, validators: [Validators.required, Validators.min(0)] }),
    }));
  }

  protected removeDispatchItem(index: number): void {
    if (!this.readOnly() && this.dispatchItems.length > 1) {
      this.dispatchItems.removeAt(index);
      this.onDispatchTotalsChange();
    }
  }

  protected stockGroupForItem(item: DispatchItemForm): GroupedStockItem | undefined {
    const key = item.controls.stockGroupKey.value;
    return this.availableStockGroups().find(
      (group) => this.stockGroupKey(group.cropName, group.gradeName) === key,
    );
  }

  protected isStockGroupUsed(key: string, itemIndex: number): boolean {
    return this.dispatchItems.controls.some(
      (item, index) => index !== itemIndex && item.controls.stockGroupKey.value === key,
    );
  }

  protected toggleStockCrop(cropKey: string, event?: Event): void {
    const isExpanded = !this.expandedStockCrops().has(cropKey);
    this.expandedStockCrops.update((expanded) => {
      const next = new Set(expanded);
      if (next.has(cropKey)) {
        next.delete(cropKey);
      } else {
        next.add(cropKey);
      }
      return next;
    });

    if (isExpanded && event?.currentTarget instanceof HTMLElement) {
      const card = event.currentTarget.closest<HTMLElement>('.stock-group-card');
      const list = card?.closest<HTMLElement>('.stock-list');
      const details = card?.querySelector<HTMLElement>('.crop-grades-list');
      if (card && list && details) {
        requestAnimationFrame(() => {
          if (!card.isConnected || !list.isConnected || !details.isConnected) {
            return;
          }
          const listBounds = list.getBoundingClientRect();
          const detailsBounds = details.getBoundingClientRect();
          const scrollDistance = details.scrollHeight <= list.clientHeight
            ? detailsBounds.bottom - listBounds.bottom + 12
            : detailsBounds.top - listBounds.top - 8;
          if (scrollDistance > 0) {
            list.scrollTo({ top: list.scrollTop + scrollDistance, behavior: 'smooth' });
          }
        });
      }
    }
  }

  protected isStockCropExpanded(cropKey: string): boolean {
    return this.expandedStockCrops().has(cropKey);
  }

  protected openDispatchForStockGrade(cropName: string, gradeName: string): void {
    const stockGroupKey = this.stockGroupKey(cropName, gradeName);
    if (
      this.readOnly() ||
      !this.availableStockGroups().some((group) => this.groupKeyForItem(group) === stockGroupKey)
    ) {
      return;
    }

    this.openDispatchModal();
    this.dispatchItems.at(0)?.controls.stockGroupKey.setValue(stockGroupKey);
  }

  protected groupKeyForItem(group: GroupedStockItem): string {
    return this.stockGroupKey(group.cropName, group.gradeName);
  }

  protected supportedGradeName(value: string): string | null {
    const grade = value.trim().replace(/\s+/g, ' ').toLowerCase();
    return grade === 'grade a' ? 'Grade A' : grade === 'grade b' ? 'Grade B' : grade === 'grade c' ? 'Grade C' : null;
  }

  private stockGroupKey(cropName: string, gradeName: string): string {
    return JSON.stringify([this.normalizeCropName(cropName), gradeName.trim().replace(/\s+/g, ' ').toLowerCase()]);
  }

  private normalizeCropName(value: string): string {
    return value.trim().replace(/\s+/g, ' ').toLowerCase();
  }

  private isSupportedGrade(value: string): boolean {
    return this.supportedGradeName(value) !== null;
  }

  protected lineTotal(item: DispatchItemForm): number {
    const weight = item.controls.weightKg.value;
    const rate = item.controls.ratePerKg.value;
    return this.roundMoney(weight * rate);
  }

  protected grandTotal(): number {
    return this.roundMoney(this.dispatchItems.controls.reduce((total, item) => total + this.lineTotal(item), 0));
  }

  protected totalBoxesForForm(): number {
    return this.dispatchItems.controls.reduce((total, item) => total + item.controls.boxesSold.value, 0);
  }

  protected totalWeightForForm(): number {
    return this.roundMoney(this.dispatchItems.controls.reduce((total, item) => total + item.controls.weightKg.value, 0));
  }

  protected onDispatchPaymentStatusChange(amountInput?: HTMLInputElement): void {
    const status = this.dispatchForm.controls.paymentStatus.value;
    const total = this.grandTotal();
    if (status === 'PENDING') {
      this.dispatchForm.controls.amountReceived.setValue(0);
    } else if (status === 'PAID') {
      this.dispatchForm.controls.amountReceived.setValue(total > 0 ? total : 0);
      if (total <= 0) {
        this.dispatchForm.controls.paymentStatus.setValue('PENDING');
      }
    } else if (status === 'PARTIAL' && total > 0) {
      const currentAmount = Number(this.dispatchForm.controls.amountReceived.value);
      if (!(currentAmount > 0 && currentAmount < total)) {
        this.dispatchForm.controls.amountReceived.setValue(0);
      }
      amountInput?.focus();
    } else {
      this.dispatchForm.controls.amountReceived.setValue(0);
      this.dispatchForm.controls.paymentStatus.setValue('PENDING');
    }
  }

  protected onDispatchTotalsChange(): void {
    const status = this.dispatchForm.controls.paymentStatus.value;
    const amountControl = this.dispatchForm.controls.amountReceived;
    const total = this.grandTotal();
    if (status === 'PENDING') {
      amountControl.setValue(0);
    } else if (status === 'PAID') {
      amountControl.setValue(total > 0 ? total : 0);
      if (total <= 0) {
        this.dispatchForm.controls.paymentStatus.setValue('PENDING');
      }
    } else {
      this.syncDispatchPaymentStatus();
    }
  }

  protected onDispatchAmountChange(): void {
    this.syncDispatchPaymentStatus();
  }

  protected async saveDispatch(): Promise<void> {
    if (this.readOnly()) {
      return;
    }
    this.clearMessages();
    const value = this.dispatchForm.getRawValue();
    if (!value.buyerId || !this.buyers().some((buyer) => buyer.id === value.buyerId)) {
      this.showDispatchError('Select a saved company before creating the dispatch.');
      return;
    }
    if (!value.dispatchDate) {
      this.showDispatchError('Enter a dispatch date.');
      return;
    }
    if (value.dispatchDate > this.todayIsoDate) {
      this.showDispatchError('Dispatch date cannot be in the future.');
      return;
    }
    if (value.packagingItemId || value.packagingQuantity != null) {
      const packaging = this.packagingStock().find((item) => item.itemId === value.packagingItemId);
      const quantity = Number(value.packagingQuantity);
      if (!packaging || !Number.isSafeInteger(quantity) || quantity < 1) {
        this.showDispatchError('Choose a packaging item and enter a positive whole number of boxes.');
        return;
      }
      if (quantity > packaging.availableQty) {
        this.showDispatchError(`${packaging.name} has ${packaging.availableQty} boxes available.`);
        return;
      }
    }
    if (!this.dispatchItems.length) {
      this.showDispatchError('Add at least one dispatch item.');
      return;
    }
    const selectedItems: Array<{
      stockGroup: GroupedStockItem;
      boxesSold: number;
      weightKg: number;
      ratePerKg: number;
    }> = [];
    for (const [index, item] of this.dispatchItems.controls.entries()) {
      const group = this.stockGroupForItem(item);
      if (!group) {
        this.showDispatchError(`Select available crop and grade stock for item ${index + 1}.`);
        return;
      }
      const boxesSold = Number(item.controls.boxesSold.value);
      if (!Number.isSafeInteger(boxesSold) || boxesSold < 1) {
        this.showDispatchError(`Enter at least one whole box for item ${index + 1}.`);
        return;
      }
      if (boxesSold > group.totalRemainingBoxes) {
        this.showDispatchError(`Boxes exceed available stock for ${group.cropName} • ${group.gradeName}.`);
        return;
      }
      const weightKg = Number(item.controls.weightKg.value);
      if (!Number.isFinite(weightKg) || weightKg <= 0) {
        this.showDispatchError(`Enter a weight greater than zero for item ${index + 1}.`);
        return;
      }
      if (weightKg > group.totalRemainingWeightKg) {
        this.showDispatchError(`Weight exceeds available stock for ${group.cropName} • ${group.gradeName}.`);
        return;
      }
      const ratePerKg = Number(item.controls.ratePerKg.value);
      if (!Number.isFinite(ratePerKg) || ratePerKg < 0) {
        this.showDispatchError(`Enter a non-negative rate for item ${index + 1}.`);
        return;
      }
      selectedItems.push({
        stockGroup: group,
        boxesSold,
        weightKg,
        ratePerKg,
      });
    }
    const total = this.grandTotal();
    const amountReceived = this.roundMoney(Number(value.amountReceived));
    if (!Number.isFinite(Number(value.amountReceived)) || amountReceived < 0 || amountReceived > total) {
      this.showDispatchError('Amount received must be between zero and the dispatch total.');
      return;
    }
    if (this.expectedPaymentStatus(amountReceived, total) !== value.paymentStatus) {
      this.showDispatchError('Payment status must match the amount received and dispatch total.');
      return;
    }
    if (this.dispatchForm.invalid) {
      this.dispatchForm.markAllAsTouched();
      this.showDispatchError('Please complete all required dispatch fields with valid values.');
      return;
    }
    this.busy.set(true);
    try {
      const input: CreateExportDispatchInput = {
        farmId: this.farmId(),
        buyerId: value.buyerId,
        dispatchDate: value.dispatchDate,
        amountReceived,
        paymentStatus: value.paymentStatus,
        ...(value.packagingItemId
          ? {
            packagingItemId: value.packagingItemId,
            packagingQuantity: Number(value.packagingQuantity),
          }
          : {}),
        notes: value.notes.trim() || null,
        items: selectedItems.map(({ stockGroup, ...item }) => ({
          cropName: stockGroup.cropName,
          gradeName: stockGroup.gradeName,
          boxesSold: item.boxesSold,
          weightKg: item.weightKg,
          ratePerKg: item.ratePerKg,
        })),
      };
      await this.exportService.createExportDispatch(input);
      this.dispatchModalOpen.set(false);
      const loaded = await this.loadData();
      if (loaded) {
        this.notifications.success('Dispatch saved and stock updated.');
      }
    } catch (error) {
      this.showDispatchError(error instanceof Error ? error.message : 'Could not save this dispatch.');
    } finally {
      this.busy.set(false);
    }
  }

  protected async loadPackagingStock(): Promise<void> {
    try {
      const stock = await this.godownService.getStockSummary(this.farmId());
      this.packagingStock.set(stock.filter((item) =>
        (item.category === 'PACKING' || item.category === 'PACKAGING') &&
        item.unit === 'box',
      ));
    } catch (error) {
      this.showDispatchError(error instanceof Error ? error.message : 'Packaging stock could not be loaded.');
    }
  }

  protected packagingAvailable(itemId: string): number {
    return this.packagingStock().find((item) => item.itemId === itemId)?.availableQty ?? 0;
  }

  protected packagingLabel(item: GodownStock): string {
    return `${item.name} — Available: ${item.availableQty} boxes`;
  }

  protected startPaymentEdit(dispatch: ExportDispatch): void {
    if (this.readOnly()) {
      return;
    }
    this.errorMessage.set('');
    this.paymentEditId.set(dispatch.id);
    this.paymentForm.reset({
      amountReceived: null,
      paymentStatus: dispatch.payment_status,
    });
  }

  protected dueAmount(dispatch: ExportDispatch): number {
    return this.roundMoney(Math.max(0, dispatch.total_amount - dispatch.amount_received));
  }

  protected onPaymentAmountChange(dispatch: ExportDispatch): void {
    const additionalPayment = this.paymentForm.controls.amountReceived.value;
    if (
      additionalPayment === null ||
      !Number.isFinite(additionalPayment) ||
      additionalPayment < 0 ||
      additionalPayment > this.dueAmount(dispatch)
    ) {
      return;
    }
    this.syncPaymentEditStatus(dispatch, additionalPayment);
  }

  protected canSavePayment(dispatch: ExportDispatch): boolean {
    const additionalPayment = this.paymentForm.controls.amountReceived.value;
    if (
      this.busy() ||
      this.readOnly() ||
      this.paymentForm.invalid ||
      additionalPayment === null ||
      !Number.isFinite(additionalPayment) ||
      additionalPayment < 0 ||
      additionalPayment > this.dueAmount(dispatch)
    ) {
      return false;
    }
    const totalReceived = this.roundMoney(Math.min(
      dispatch.total_amount,
      dispatch.amount_received + additionalPayment,
    ));
    return this.expectedPaymentStatus(totalReceived, dispatch.total_amount) ===
      this.paymentForm.controls.paymentStatus.value;
  }

  protected cancelPaymentEdit(): void {
    this.paymentEditId.set(null);
  }

  protected onPaymentEditStatusChange(dispatch: ExportDispatch, amountInput?: HTMLInputElement): void {
    const status = this.paymentForm.controls.paymentStatus.value;
    const due = this.dueAmount(dispatch);
    if (status === 'PENDING') {
      this.paymentForm.controls.amountReceived.setValue(null);
    } else if (status === 'PAID') {
      this.paymentForm.controls.amountReceived.setValue(due);
    } else if (status === 'PARTIAL') {
      const current = this.paymentForm.controls.amountReceived.value;
      const newTotal = current === null
        ? dispatch.amount_received
        : this.roundMoney(dispatch.amount_received + current);
      if (!(newTotal > 0 && newTotal < dispatch.total_amount)) {
        this.paymentForm.controls.amountReceived.setValue(null);
      }
      amountInput?.focus();
      return;
    }
    this.onPaymentAmountChange(dispatch);
  }

  protected async savePayment(dispatch: ExportDispatch): Promise<void> {
    if (this.readOnly()) {
      return;
    }
    this.errorMessage.set('');
    this.onPaymentAmountChange(dispatch);
    const value = this.paymentForm.getRawValue();
    const additionalPayment = value.amountReceived;
    if (
      additionalPayment === null ||
      !Number.isFinite(additionalPayment) ||
      additionalPayment < 0 ||
      additionalPayment > this.dueAmount(dispatch)
    ) {
      this.errorMessage.set('Amount received must be greater than or equal to zero and cannot exceed the remaining due.');
      return;
    }
    const amountReceived = this.roundMoney(Math.min(
      dispatch.total_amount,
      dispatch.amount_received + additionalPayment,
    ));
    if (
      this.paymentForm.invalid ||
      this.expectedPaymentStatus(amountReceived, dispatch.total_amount) !== value.paymentStatus
    ) {
      this.errorMessage.set('Payment status must match the amount received and dispatch total.');
      return;
    }
    this.busy.set(true);
    try {
      const updated = await this.exportService.updateDispatchPayment(
        dispatch.id,
        amountReceived,
        value.paymentStatus,
      );
      this.dispatches.update((dispatches) =>
        dispatches.map((item) => item.id === updated.id ? updated : item),
      );
      this.paymentEditId.set(null);
      this.notifications.success('Payment details updated.');
    } catch (error) {
      this.errorMessage.set(error instanceof Error ? error.message : 'Could not update payment details.');
    } finally {
      this.busy.set(false);
    }
  }

  private syncPaymentEditStatus(dispatch: ExportDispatch, additionalPayment: number): void {
    const newTotalReceived = this.roundMoney(Math.min(
      dispatch.total_amount,
      dispatch.amount_received + additionalPayment,
    ));
    this.paymentForm.controls.paymentStatus.setValue(
      this.expectedPaymentStatus(newTotalReceived, dispatch.total_amount),
      { emitEvent: false },
    );
  }

  protected formatMoney(amount: number): string {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 2,
    }).format(amount);
  }

  protected formatWeight(weight: number): string {
    return new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(weight);
  }

  private contactSummary(dispatch: ExportDispatch): string {
    return [
      dispatch.contact_person.trim(),
      dispatch.contact_mobile?.trim(),
      dispatch.location.trim(),
    ].filter((value): value is string => Boolean(value)).join(' • ');
  }

  private async loadData(): Promise<boolean> {
    const requestId = ++this.loadRequestId;
    this.loading.set(true);
    this.errorMessage.set('');
    try {
      const [batches, dispatches, buyers, availableStock] = await Promise.all([
        this.exportService.getHarvestBatches(this.farmId()),
        this.exportService.getExportDispatches(this.farmId()),
        this.exportService.getDispatchBuyers(this.farmId()),
        this.exportService.getGroupedAvailableStock(this.farmId()),
      ]);
      if (requestId !== this.loadRequestId) {
        return false;
      }
      this.batches.set(batches);
      this.dispatches.set(dispatches);
      this.buyers.set(buyers);
      this.availableStockGroups.set(
        availableStock.filter((group) => this.isSupportedGrade(group.gradeName)),
      );
      return true;
    } catch (error) {
      if (requestId === this.loadRequestId) {
        this.errorMessage.set(error instanceof Error ? error.message : 'Could not load stock and dispatches.');
      }
      return false;
    } finally {
      if (requestId === this.loadRequestId) {
        this.loading.set(false);
      }
    }
  }

  private expectedPaymentStatus(amountReceived: number, total: number): DispatchPaymentStatus {
    if (amountReceived <= 0) {
      return 'PENDING';
    }
    return amountReceived >= total ? 'PAID' : 'PARTIAL';
  }

  private syncDispatchPaymentStatus(): void {
    const total = this.grandTotal();
    const amountControl = this.dispatchForm.controls.amountReceived;
    const statusControl = this.dispatchForm.controls.paymentStatus;
    if (total <= 0) {
      amountControl.setValue(0, { emitEvent: false });
      statusControl.setValue('PENDING', { emitEvent: false });
      return;
    }

    const rawAmount = Number(amountControl.value);
    const amount = Number.isFinite(rawAmount)
      ? this.roundMoney(Math.min(Math.max(rawAmount, 0), total))
      : 0;
    amountControl.setValue(amount, { emitEvent: false });
    statusControl.setValue(
      amount <= 0 ? 'PENDING' : amount >= total ? 'PAID' : 'PARTIAL',
      { emitEvent: false },
    );
  }

  private showDispatchError(message: string): void {
    this.errorMessage.set(message);
    this.notifications.error(message);
  }

  private roundMoney(value: number): number {
    return Number((Number.isFinite(value) ? value : 0).toFixed(2));
  }

  private clearMessages(): void {
    this.errorMessage.set('');
  }
}
