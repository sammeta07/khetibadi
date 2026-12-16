import { CommonModule } from '@angular/common';
import { Component, HostListener, OnInit, computed, inject, input, signal } from '@angular/core';
import { FormArray, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { NotificationService } from '../../core/notifications/notification.service';
import { SmartTitleCasePipe } from '../../shared/pipes/smart-title-case.pipe';
import { getTodayDate } from '../../shared/utils/local-date.util';
import {
  CreateExportDispatchInput,
  DispatchBuyer,
  DispatchPaymentStatus,
  ExportDispatch,
  ExportDispatchService,
  HarvestBatch,
} from './export-dispatch.service';

type ExportDispatchView = 'stock' | 'dispatches';

const STOCK_UNIT_LABELS: Record<string, string> = {
  piece: 'Pieces',
  pieces: 'Pieces',
  box: 'Boxes',
  boxes: 'Boxes',
  crate: 'Crates',
  crates: 'Crates',
  bunch: 'Bunches',
  bunches: 'Bunches',
  litre: 'Litres',
  litres: 'Litres',
  quintal: 'Quintal',
  ton: 'Ton',
};

interface StockGradeGroup {
  key: string;
  gradeName: string;
  remainingByUnit: Array<{ unit: string; quantity: number }>;
  batches: HarvestBatch[];
}

interface StockCropGroup {
  key: string;
  cropName: string;
  remainingByUnit: Array<{ unit: string; quantity: number }>;
  grades: StockGradeGroup[];
}

interface StockGradeGroupBuilder {
  key: string;
  gradeName: string;
  quantities: Map<string, number>;
  batches: HarvestBatch[];
}

interface StockCropGroupBuilder {
  key: string;
  cropName: string;
  grades: Map<string, StockGradeGroupBuilder>;
}

interface DispatchStockItem {
  batchId: string;
  cropName: string;
  gradeName: string;
  unit: string;
  availableQuantity: number;
  chunkCode: string;
  harvestDate: string;
}

interface LastSoldRate {
  buyerKey: string;
  buyerName: string;
  rate: number;
  unit: string;
}

type DispatchDisplayStatus = 'PAID' | 'PARTIAL' | 'DUE';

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
  selected: FormControl<boolean>;
  configured: FormControl<boolean>;
  batchId: FormControl<string>;
  quantity: FormControl<number>;
  ratePerUnit: FormControl<number>;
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
  readonly view = input<ExportDispatchView>('dispatches');

  private readonly exportService = inject(ExportDispatchService);
  private readonly notifications = inject(NotificationService);
  private loadRequestId = 0;
  private dispatchPaymentStatusManuallySelected = false;

  protected readonly loading = signal(true);
  protected readonly busy = signal(false);
  protected readonly todayIsoDate = getTodayDate();
  protected readonly dispatchModalOpen = signal(false);
  protected readonly dispatchItemDialogOpen = signal(false);
  protected readonly activeDispatchItem = signal<DispatchItemForm | null>(null);
  protected readonly dispatchItemDraftForm = new FormGroup({
    quantity: new FormControl<number | null>(null, { validators: [Validators.required] }),
    ratePerUnit: new FormControl<number | null>(null, { validators: [Validators.required] }),
  });
  protected readonly paymentEditId = signal<string | null>(null);
  protected readonly errorMessage = signal('');
  protected readonly buyers = signal<DispatchBuyer[]>([]);
  protected readonly buyerDropdownOpen = signal(false);
  protected readonly paymentStatusDropdownOpen = signal(false);
  protected readonly paymentStatusDropdownPosition = signal<DropdownPosition | null>(null);
  protected readonly paymentStatusOptions: { value: DispatchPaymentStatus; label: string }[] = [
    { value: 'PENDING', label: 'Pending' },
    { value: 'PARTIAL', label: 'Partial' },
    { value: 'PAID', label: 'Paid' },
  ];
  protected readonly batches = signal<HarvestBatch[]>([]);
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
      const status: DispatchDisplayStatus = dueAmount === 0
        ? 'PAID'
        : dispatch.payment_status === 'PARTIAL'
          ? 'PARTIAL'
          : 'DUE';
      group.dispatches.push({
        record: dispatch,
        id: dispatch.id,
        dispatchDate: dispatch.dispatch_date,
        status,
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
  protected readonly expandedDispatchBuyers = signal<Set<string>>(new Set());
  protected readonly stockGroups = computed(() => {
    const groups = new Map<string, StockCropGroupBuilder>();
    for (const batch of this.batches()) {
      const gradeName = this.supportedGradeName(batch.grade_name);
      if (!gradeName || batch.remaining_quantity <= 0) {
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
          quantities: new Map(),
          batches: [],
        };
        cropGroup.grades.set(gradeKey, gradeGroup);
      }
      const unitKey = batch.unit.trim().toLowerCase();
      gradeGroup.quantities.set(
        unitKey,
        (gradeGroup.quantities.get(unitKey) ?? 0) + batch.remaining_quantity,
      );
      gradeGroup.batches.push(batch);
    }
    return [...groups.values()]
      .map<StockCropGroup>((group) => {
        const grades = [...group.grades.values()]
          .map(({ quantities, ...grade }) => ({
            ...grade,
            remainingByUnit: [...quantities].map(([unit, quantity]) => ({ unit, quantity })),
          }))
          .sort((a, b) =>
            a.gradeName.localeCompare(b.gradeName, undefined, { numeric: true, sensitivity: 'base' }),
          );
        const cropQuantities = new Map<string, number>();
        for (const grade of grades) {
          for (const total of grade.remainingByUnit) {
            cropQuantities.set(total.unit, (cropQuantities.get(total.unit) ?? 0) + total.quantity);
          }
        }
        return {
          key: group.key,
          cropName: group.cropName,
          grades,
          remainingByUnit: [...cropQuantities].map(([unit, quantity]) => ({ unit, quantity })),
        };
      })
      .filter((group) => group.grades.length > 0)
      .sort((a, b) => a.cropName.localeCompare(b.cropName, undefined, { sensitivity: 'base' }));
  });
  protected readonly availableDispatchItems = computed<DispatchStockItem[]>(() =>
    this.batches()
      .filter((batch) => batch.remaining_quantity > 0)
      .map((batch) => ({
        batchId: batch.id,
        cropName: batch.crop_name.trim().replace(/\s+/g, ' '),
        gradeName: batch.grade_name.trim().replace(/\s+/g, ' '),
        unit: batch.unit,
        availableQuantity: batch.remaining_quantity,
        chunkCode: batch.chunk_code,
        harvestDate: batch.harvest_date,
      }))
      .sort((first, second) =>
        first.cropName.localeCompare(second.cropName, undefined, { sensitivity: 'base' }) ||
        first.gradeName.localeCompare(second.gradeName, undefined, { sensitivity: 'base' }) ||
        first.harvestDate.localeCompare(second.harvestDate) ||
        first.chunkCode.localeCompare(second.chunkCode, undefined, { numeric: true }),
      ),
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
    items: new FormArray<DispatchItemForm>([]),
  });

  protected readonly paymentForm = new FormGroup({
    amountReceived: new FormControl<number | null>(null, { validators: [Validators.required, Validators.min(0)] }),
    paymentStatus: new FormControl<DispatchPaymentStatus>('PENDING', { nonNullable: true }),
  });

  ngOnInit(): void {
    void this.loadData();
  }

  protected get dispatchItems(): FormArray<DispatchItemForm> {
    return this.dispatchForm.controls.items;
  }

  protected selectedBuyer(): DispatchBuyer | null {
    const buyerId = this.dispatchForm.controls.buyerId.value;
    return this.buyers().find((buyer) => buyer.id === buyerId) ?? null;
  }

  protected selectedBuyerLabel(): string {
    const buyer = this.selectedBuyer();
    return buyer ? `${buyer.company_name} — ${buyer.location}` : 'Select Buyer';
  }

  protected toggleBuyerDropdown(): void {
    if (this.busy() || !this.buyers().length) {
      return;
    }
    if (this.buyerDropdownOpen()) {
      this.closeBuyerDropdown();
      return;
    }

    this.closePaymentStatusDropdown();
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
    this.dispatchPaymentStatusManuallySelected = true;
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
    this.syncDispatchItemSelectionAvailability();
  }

  private syncDispatchItemSelectionAvailability(): void {
    const buyerId = this.dispatchForm.controls.buyerId.value;
    const shouldDisable = this.busy() || !this.buyers().some((buyer) => buyer.id === buyerId);
    for (const item of this.dispatchItems.controls) {
      const selected = item.controls.selected;
      if (shouldDisable && !selected.disabled) {
        selected.disable({ emitEvent: false });
      } else if (!shouldDisable && selected.disabled) {
        selected.enable({ emitEvent: false });
      }
    }
  }

  protected closeBuyerDropdown(): void {
    this.buyerDropdownOpen.set(false);
  }

  @HostListener('document:click', ['$event'])
  protected closeDropdownsWhenClickingOutside(event: MouseEvent): void {
    const target = event.target;
    if (
      !(target instanceof Element) ||
      !target.closest('.buyer-select-dropdown, .status-select-dropdown')
    ) {
      this.closeBuyerDropdown();
      this.closePaymentStatusDropdown();
    }
  }

  protected openDispatchModal(): void {
    if (this.readOnly()) {
      return;
    }
    this.closeBuyerDropdown();
    this.closePaymentStatusDropdown();
    this.dispatchItemDialogOpen.set(false);
    this.activeDispatchItem.set(null);
    this.clearMessages();
    this.dispatchPaymentStatusManuallySelected = false;
    this.dispatchForm.reset({
      dispatchDate: getTodayDate(),
      buyerId: '',
      paymentStatus: 'PENDING',
      amountReceived: 0,
    });
    this.dispatchItems.clear();
    for (const stockItem of this.availableDispatchItems()) {
      this.addDispatchItem(stockItem);
    }
    this.syncDispatchItemSelectionAvailability();
    this.dispatchModalOpen.set(true);
  }

  protected closeDispatchModal(): void {
    if (this.busy()) {
      return;
    }
    this.closeBuyerDropdown();
    this.closePaymentStatusDropdown();
    if (this.dispatchItemDialogOpen()) {
      this.cancelDispatchItemDialog();
    }
    this.dispatchModalOpen.set(false);
    this.clearMessages();
  }

  private addDispatchItem(stockItem: DispatchStockItem): void {
    if (this.readOnly()) {
      return;
    }
    this.dispatchItems.push(new FormGroup({
      selected: new FormControl(false, { nonNullable: true }),
      configured: new FormControl(false, { nonNullable: true }),
      batchId: new FormControl(stockItem.batchId, { nonNullable: true }),
      quantity: new FormControl(0, { nonNullable: true }),
      ratePerUnit: new FormControl(0, { nonNullable: true }),
    }));
  }

  protected onDispatchItemSelectionChange(item: DispatchItemForm, event: Event): void {
    const stockItem = this.dispatchStockItemForForm(item);
    const selected = (event.currentTarget as HTMLInputElement).checked;
    if (selected && stockItem) {
      item.controls.selected.setValue(true, { emitEvent: false });
      this.openDispatchItemDialog(item);
    } else {
      item.controls.selected.setValue(false, { emitEvent: false });
      item.controls.configured.setValue(false, { emitEvent: false });
      item.controls.quantity.setValue(0, { emitEvent: false });
      item.controls.ratePerUnit.setValue(0, { emitEvent: false });
      this.onDispatchTotalsChange();
    }
  }

  protected openDispatchItemDialog(item: DispatchItemForm): void {
    if (this.busy() || this.dispatchItemDialogOpen()) {
      return;
    }
    const stockItem = this.dispatchStockItemForForm(item);
    if (!stockItem) {
      item.controls.selected.setValue(false, { emitEvent: false });
      item.controls.configured.setValue(false, { emitEvent: false });
      return;
    }
    const quantity = this.dispatchItemDraftForm.controls.quantity;
    const rate = this.dispatchItemDraftForm.controls.ratePerUnit;
    quantity.setValidators([
      Validators.required,
      Validators.min(0.01),
      Validators.max(stockItem.availableQuantity),
    ]);
    rate.setValidators([Validators.required, Validators.min(0.01)]);
    this.dispatchItemDraftForm.setValue({
      quantity: item.controls.configured.value
        ? item.controls.quantity.value
        : null,
      ratePerUnit: item.controls.configured.value ? item.controls.ratePerUnit.value : null,
    });
    this.dispatchItemDraftForm.markAsPristine();
    this.dispatchItemDraftForm.markAsUntouched();
    this.dispatchItemDraftForm.updateValueAndValidity();
    this.activeDispatchItem.set(item);
    this.dispatchItemDialogOpen.set(true);
  }

  protected cancelDispatchItemDialog(): void {
    const item = this.activeDispatchItem();
    if (item && !item.controls.configured.value) {
      item.controls.selected.setValue(false, { emitEvent: false });
      item.controls.quantity.setValue(0, { emitEvent: false });
      item.controls.ratePerUnit.setValue(0, { emitEvent: false });
    }
    this.dispatchItemDialogOpen.set(false);
    this.activeDispatchItem.set(null);
  }

  protected confirmDispatchItemDialog(): void {
    const item = this.activeDispatchItem();
    const stockItem = item ? this.dispatchStockItemForForm(item) : undefined;
    if (!item || !stockItem) {
      this.cancelDispatchItemDialog();
      return;
    }
    this.dispatchItemDraftForm.markAllAsTouched();
    const quantity = Number(this.dispatchItemDraftForm.controls.quantity.value);
    const ratePerUnit = Number(this.dispatchItemDraftForm.controls.ratePerUnit.value);
    if (
      this.dispatchItemQuantityError(quantity, stockItem) ||
      this.dispatchItemRateError(ratePerUnit) ||
      this.dispatchItemDraftForm.invalid
    ) {
      return;
    }
    item.controls.quantity.setValue(quantity, { emitEvent: false });
    item.controls.ratePerUnit.setValue(ratePerUnit, { emitEvent: false });
    item.controls.selected.setValue(true, { emitEvent: false });
    item.controls.configured.setValue(true, { emitEvent: false });
    this.dispatchItemDialogOpen.set(false);
    this.activeDispatchItem.set(null);
    this.onDispatchTotalsChange();
  }

  protected activeDispatchStockItem(): DispatchStockItem | undefined {
    const item = this.activeDispatchItem();
    return item ? this.dispatchStockItemForForm(item) : undefined;
  }

  protected draftQuantityError(): string | null {
    const control = this.dispatchItemDraftForm.controls.quantity;
    if (control.value == null) {
      return 'Enter a quantity greater than zero.';
    }
    return this.dispatchItemQuantityError(control.value, this.activeDispatchStockItem());
  }

  protected draftRateError(): string | null {
    const control = this.dispatchItemDraftForm.controls.ratePerUnit;
    if (control.value == null) {
      return 'Enter a rate greater than zero.';
    }
    return this.dispatchItemRateError(control.value);
  }

  protected lastSoldRates(stockItem: DispatchStockItem): LastSoldRate[] {
    const cropName = this.normalizeCropName(stockItem.cropName);
    const gradeName = this.normalizeCropName(stockItem.gradeName);
    const unit = this.normalizeCropName(stockItem.unit);
    const newestFirst = [...this.dispatches()].sort((left, right) =>
      right.dispatch_date.localeCompare(left.dispatch_date) ||
      right.created_at.localeCompare(left.created_at) ||
      right.id.localeCompare(left.id),
    );
    const latestRates = new Map<string, LastSoldRate>();

    for (const dispatch of newestFirst) {
      const buyerName = dispatch.company_name.trim();
      const buyerKey = dispatch.buyer_id ?? buyerName.toLowerCase();
      if (latestRates.has(buyerKey)) {
        continue;
      }

      const matchingItem = dispatch.items.find((item) =>
        this.normalizeCropName(item.crop_name) === cropName &&
        this.normalizeCropName(item.grade_name) === gradeName &&
        this.normalizeCropName(item.unit) === unit &&
        Number.isFinite(item.rate_per_unit) &&
        item.rate_per_unit > 0,
      );
      if (matchingItem) {
        latestRates.set(buyerKey, {
          buyerKey,
          buyerName,
          rate: matchingItem.rate_per_unit,
          unit: matchingItem.unit,
        });
      }
    }

    return [...latestRates.values()];
  }

  protected draftLineTotal(): number {
    const quantity = Number(this.dispatchItemDraftForm.controls.quantity.value ?? 0);
    const rate = Number(this.dispatchItemDraftForm.controls.ratePerUnit.value ?? 0);
    return this.roundMoney(
      Number.isFinite(quantity) && Number.isFinite(rate) ? quantity * rate : 0,
    );
  }

  private dispatchItemQuantityError(value: number, stockItem?: DispatchStockItem): string | null {
    if (!Number.isFinite(value) || value <= 0) {
      return 'Enter a quantity greater than zero.';
    }
    if (Math.abs(value * 100 - Math.round(value * 100)) > 1e-8) {
      return 'Use no more than two decimal places.';
    }
    if (!stockItem) {
      return 'This stock item is no longer available. Close and reopen the dialog.';
    }
    return value > stockItem.availableQuantity
      ? `Maximum available is ${this.formatQuantity(stockItem.availableQuantity)} ${this.formatUnit(stockItem.unit)}.`
      : null;
  }

  private dispatchItemRateError(value: number): string | null {
    if (!Number.isFinite(value) || value <= 0) {
      return 'Enter a rate greater than zero.';
    }
    return Math.abs(value * 100 - Math.round(value * 100)) > 1e-8
      ? 'Use no more than two decimal places.'
      : null;
  }

  protected dispatchStockItemForForm(item: DispatchItemForm): DispatchStockItem | undefined {
    const batchId = item.controls.batchId.value;
    return this.availableDispatchItems().find((stockItem) => stockItem.batchId === batchId);
  }

  protected selectedDispatchItemCount(): number {
    return this.dispatchItems.controls.filter((item) =>
      item.controls.selected.value && item.controls.configured.value,
    ).length;
  }

  protected dispatchDateError(): string | null {
    const date = this.dispatchForm.controls.dispatchDate.value;
    if (!date) {
      return 'Enter a dispatch date.';
    }
    return date > this.todayIsoDate ? 'Dispatch date cannot be in the future.' : null;
  }

  protected dispatchBuyerError(): string | null {
    const buyerId = this.dispatchForm.controls.buyerId.value;
    if (!buyerId || !this.buyers().some((buyer) => buyer.id === buyerId)) {
      return this.buyers().length
        ? 'Please select a buyer.'
        : 'Add a buyer before creating a dispatch.';
    }
    return null;
  }

  protected dispatchItemsError(): string | null {
    return this.availableDispatchItems().length > 0 && this.selectedDispatchItemCount() === 0
      ? 'Select at least one stock item to dispatch.'
      : null;
  }

  protected canSaveDispatch(): boolean {
    if (
      this.busy() ||
      this.dispatchItemDialogOpen() ||
      this.dispatchForm.invalid ||
      this.selectedDispatchItemCount() === 0
    ) {
      return false;
    }
    const form = this.dispatchForm.getRawValue();
    if (
      !form.buyerId ||
      !this.buyers().some((buyer) => buyer.id === form.buyerId) ||
      !form.dispatchDate ||
      form.dispatchDate > this.todayIsoDate
    ) {
      return false;
    }
    for (const item of this.dispatchItems.controls) {
      if (!item.controls.selected.value || !item.controls.configured.value) {
        continue;
      }
      if (!this.dispatchStockItemForForm(item) || this.quantityError(item) || this.rateError(item)) {
        return false;
      }
    }
    const total = this.grandTotal();
    const amountReceived = Number(form.amountReceived);
    return Number.isFinite(amountReceived) &&
      amountReceived >= 0 &&
      amountReceived <= total &&
      this.expectedPaymentStatus(this.roundMoney(amountReceived), total) === form.paymentStatus;
  }

  protected quantityError(item: DispatchItemForm): string | null {
    return this.dispatchItemQuantityError(
      Number(item.controls.quantity.value),
      this.dispatchStockItemForForm(item),
    );
  }

  protected rateError(item: DispatchItemForm): string | null {
    return this.dispatchItemRateError(Number(item.controls.ratePerUnit.value));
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
      const list = card?.closest<HTMLElement>('.stock-crops-list');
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

  protected allStockCropsExpanded(): boolean {
    const groups = this.stockGroups();
    return groups.length > 0 && groups.every((group) => this.expandedStockCrops().has(group.key));
  }

  protected toggleAllStockCrops(): void {
    this.expandedStockCrops.set(
      this.allStockCropsExpanded()
        ? new Set()
        : new Set(this.stockGroups().map((group) => group.key)),
    );
  }

  protected isDispatchBuyerExpanded(buyerKey: string): boolean {
    return this.expandedDispatchBuyers().has(buyerKey);
  }

  protected allDispatchBuyersExpanded(): boolean {
    const groups = this.companyDispatchGroups();
    return groups.length > 0 && groups.every((group) => this.expandedDispatchBuyers().has(group.key));
  }

  protected toggleAllDispatchBuyers(): void {
    this.expandedDispatchBuyers.set(
      this.allDispatchBuyersExpanded()
        ? new Set()
        : new Set(this.companyDispatchGroups().map((group) => group.key)),
    );
  }

  protected toggleDispatchBuyer(buyerKey: string): void {
    this.expandedDispatchBuyers.update((expanded) => {
      const next = new Set(expanded);
      if (next.has(buyerKey)) {
        next.delete(buyerKey);
      } else {
        next.add(buyerKey);
      }
      return next;
    });
  }

  protected cleanOutputName(value: string): string {
    return value.trim().replace(/\s+/g, ' ').replace(/\s+Sapling$/i, '').trim();
  }

  protected supportedGradeName(value: string): string | null {
    const grade = value.trim().replace(/\s+/g, ' ').toLowerCase();
    return grade === 'grade a' ? 'Grade A' : grade === 'grade b' ? 'Grade B' : grade === 'grade c' ? 'Grade C' : null;
  }

  private normalizeCropName(value: string): string {
    return value.trim().replace(/\s+/g, ' ').toLowerCase();
  }

  private isSupportedGrade(value: string): boolean {
    return this.supportedGradeName(value) !== null;
  }

  protected lineTotal(item: DispatchItemForm): number {
    if (!item.controls.selected.value || !item.controls.configured.value) {
      return 0;
    }
    const quantity = Number(item.controls.quantity.value);
    const rate = Number(item.controls.ratePerUnit.value);
    return this.roundMoney(
      Number.isFinite(quantity) && Number.isFinite(rate) ? quantity * rate : 0,
    );
  }

  protected grandTotal(): number {
    return this.roundMoney(this.dispatchItems.controls.reduce((total, item) => total + this.lineTotal(item), 0));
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
      if (!this.dispatchPaymentStatusManuallySelected && total > 0) {
        this.dispatchForm.controls.paymentStatus.setValue('PAID');
        amountControl.setValue(total);
      } else {
        amountControl.setValue(0);
      }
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
      this.showDispatchError('Please select a buyer before creating the dispatch.');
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
    const selectedForms = this.dispatchItems.controls.filter((item) =>
      item.controls.selected.value && item.controls.configured.value,
    );
    if (!selectedForms.length) {
      this.showDispatchError('Select at least one stock item to dispatch.');
      return;
    }
    const selectedItems: Array<{
      stockItem: DispatchStockItem;
      quantity: number;
      ratePerUnit: number;
    }> = [];
    const selectedBatchIds = new Set<string>();
    for (const [index, item] of selectedForms.entries()) {
      const stockItem = this.dispatchStockItemForForm(item);
      if (!stockItem) {
        this.showDispatchError(`Stock item ${index + 1} is no longer available. Close and reopen the dialog.`);
        return;
      }
      if (selectedBatchIds.has(stockItem.batchId)) {
        this.showDispatchError('A stock batch can only be selected once.');
        return;
      }
      selectedBatchIds.add(stockItem.batchId);
      const quantity = Number(item.controls.quantity.value);
      if (!Number.isFinite(quantity) || quantity <= 0) {
        this.showDispatchError(`Enter a quantity greater than zero for item ${index + 1}.`);
        return;
      }
      const quantityIssue = this.quantityError(item);
      if (quantityIssue) {
        this.showDispatchError(`Check the quantity for item ${index + 1}: ${quantityIssue}`);
        return;
      }
      const ratePerUnit = Number(item.controls.ratePerUnit.value);
      if (!Number.isFinite(ratePerUnit) || ratePerUnit <= 0) {
        this.showDispatchError(`Enter a rate greater than zero for item ${index + 1}.`);
        return;
      }
      const rateIssue = this.rateError(item);
      if (rateIssue) {
        this.showDispatchError(`Check the rate for item ${index + 1}: ${rateIssue}`);
        return;
      }
      selectedItems.push({
        stockItem,
        quantity,
        ratePerUnit,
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
    this.syncDispatchItemSelectionAvailability();
    try {
      const input: CreateExportDispatchInput = {
        farmId: this.farmId(),
        buyerId: value.buyerId,
        dispatchDate: value.dispatchDate,
        amountReceived,
        paymentStatus: value.paymentStatus,
        notes: null,
        items: selectedItems.map(({ stockItem, ...item }) => ({
          harvestBatchId: stockItem.batchId,
          cropName: stockItem.cropName,
          gradeName: stockItem.gradeName,
          quantity: item.quantity,
          unit: stockItem.unit,
          ratePerUnit: item.ratePerUnit,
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
      this.syncDispatchItemSelectionAvailability();
    }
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

  protected formatDispatchRate(amount: number): string {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }).format(amount);
  }

  protected formatWeight(weight: number): string {
    return new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(weight);
  }

  protected formatQuantity(quantity: number): string {
    return this.formatWeight(quantity);
  }

  protected formatUnit(unit: string): string {
    const normalized = unit.trim().toLowerCase();
    return STOCK_UNIT_LABELS[normalized] ?? unit;
  }

  protected formatRateUnit(unit: string): string {
    const normalized = unit.trim().toLowerCase();
    const singular: Record<string, string> = {
      box: 'Box',
      boxes: 'Box',
      piece: 'Piece',
      pieces: 'Piece',
      crate: 'Crate',
      crates: 'Crate',
      bunch: 'Bunch',
      bunches: 'Bunch',
      litre: 'Litre',
      litres: 'Litre',
    };
    return singular[normalized] ?? this.formatUnit(unit);
  }

  private contactSummary(dispatch: ExportDispatch): string {
    return [
      dispatch.contact_person.trim(),
      dispatch.contact_mobile?.trim(),
      dispatch.location.trim(),
    ].filter((value): value is string => Boolean(value)).join(' · ');
  }

  private async loadData(): Promise<boolean> {
    const requestId = ++this.loadRequestId;
    this.loading.set(true);
    this.errorMessage.set('');
    try {
      const [batches, dispatches, buyers] = await Promise.all([
        this.exportService.getHarvestBatches(this.farmId()),
        this.exportService.getExportDispatches(this.farmId()),
        this.exportService.getDispatchBuyers(this.farmId()),
      ]);
      if (requestId !== this.loadRequestId) {
        return false;
      }
      this.batches.set(batches);
      this.dispatches.set(dispatches);
      this.buyers.set(buyers);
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
