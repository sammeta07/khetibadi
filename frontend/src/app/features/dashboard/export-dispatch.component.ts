import { CommonModule } from '@angular/common';
import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { FormArray, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { NotificationService } from '../../core/notifications/notification.service';
import { Plot } from '../../shared/models/domain.models';
import { SmartTitleCasePipe } from '../../shared/pipes/smart-title-case.pipe';
import { getTodayDate } from '../../shared/utils/local-date.util';
import { GodownService, GodownStock } from '../farm-workspace/godown/godown.service';
import { ChunkPlantation } from './farm-workspace.service';
import {
  CreateExportDispatchInput,
  DispatchBuyer,
  DispatchPaymentStatus,
  ExportDispatch,
  ExportDispatchService,
  GroupedStockItem,
  HarvestBatch,
  UpdateDispatchBuyerInput,
} from './export-dispatch.service';

type ExportTab = 'stock' | 'dispatches';
const SUPPORTED_GRADES = new Set(['grade a', 'grade b', 'grade c']);

interface StockBatchGroup {
  key: string;
  cropName: string;
  gradeName: string;
  totalRemainingBoxes: number;
  totalRemainingWeightKg: number;
  batches: HarvestBatch[];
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
  readonly chunks = input<Plot[]>([]);
  readonly plantations = input<ChunkPlantation[]>([]);
  readonly readOnly = input(false, { alias: 'readonly' });

  private readonly exportService = inject(ExportDispatchService);
  private readonly notifications = inject(NotificationService);
  private readonly godownService = inject(GodownService);
  private loadRequestId = 0;

  protected readonly activeTab = signal<ExportTab>('stock');
  protected readonly loading = signal(true);
  protected readonly busy = signal(false);
  protected readonly todayIsoDate = getTodayDate();
  protected readonly stockModalOpen = signal(false);
  protected readonly dispatchModalOpen = signal(false);
  protected readonly addCompanyModalOpen = signal(false);
  protected readonly addCompanyFromDispatch = signal(false);
  protected readonly editingBuyerId = signal<string | null>(null);
  protected readonly paymentEditId = signal<string | null>(null);
  protected readonly errorMessage = signal('');
  protected readonly buyerFormError = signal('');
  protected readonly buyers = signal<DispatchBuyer[]>([]);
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
  protected readonly expandedStockGroups = signal<Set<string>>(new Set());
  protected readonly stockGroups = computed(() => {
    const groups = new Map<string, StockBatchGroup>();
    for (const batch of this.batches()) {
      if (!this.isSupportedGrade(batch.grade_name)) {
        continue;
      }
      const key = this.stockGroupKey(batch.crop_name, batch.grade_name);
      let group = groups.get(key);
      if (!group) {
        group = {
          key,
          cropName: batch.crop_name,
          gradeName: batch.grade_name,
          totalRemainingBoxes: 0,
          totalRemainingWeightKg: 0,
          batches: [],
        };
        groups.set(key, group);
      }
      group.totalRemainingBoxes += batch.remaining_boxes;
      group.totalRemainingWeightKg += batch.remaining_weight_kg;
      group.batches.push(batch);
    }
    return [...groups.values()]
      .filter((group) => group.totalRemainingBoxes > 0)
      .sort((a, b) =>
        a.cropName.localeCompare(b.cropName, undefined, { sensitivity: 'base' }) ||
        a.gradeName.localeCompare(b.gradeName, undefined, { numeric: true, sensitivity: 'base' }),
      );
  });
  protected readonly activeChunks = computed(() =>
    this.chunks().filter((chunk) => chunk.is_active && !chunk.isDisabled),
  );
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

  protected readonly stockForm = new FormGroup({
    harvestDate: new FormControl(getTodayDate(), { nonNullable: true, validators: [Validators.required] }),
    chunkId: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    plantationId: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    gradeName: new FormControl('Grade A', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(/^Grade [ABC]$/)],
    }),
    totalBoxes: new FormControl(1, { nonNullable: true, validators: [Validators.required, Validators.min(1)] }),
    totalWeightKg: new FormControl(0, { nonNullable: true, validators: [Validators.required, Validators.min(0.01)] }),
    notes: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(2000)] }),
  });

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

  protected readonly buyerForm = new FormGroup({
    companyName: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.maxLength(150)] }),
    contactPerson: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.maxLength(150)] }),
    location: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.maxLength(200)] }),
    contactMobile: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(32)] }),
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

  protected plantationsForSelectedChunk(): ChunkPlantation[] {
    const chunkId = this.stockForm.controls.chunkId.value;
    return this.plantations().filter((plantation) => plantation.chunk_id === chunkId);
  }

  protected plantationLabel(plantation: ChunkPlantation): string {
    return plantation.plant_name;
  }

  protected onStockChunkChange(): void {
    this.stockForm.controls.plantationId.reset('');
  }

  protected selectedBuyer(): DispatchBuyer | null {
    const buyerId = this.dispatchForm.controls.buyerId.value;
    return this.buyers().find((buyer) => buyer.id === buyerId) ?? null;
  }

  protected openAddCompanyModal(fromDispatch = false): void {
    if (this.readOnly()) {
      return;
    }
    this.buyerFormError.set('');
    this.addCompanyFromDispatch.set(fromDispatch);
    this.resetBuyerForm();
    this.addCompanyModalOpen.set(true);
  }

  protected editCompany(buyer: DispatchBuyer, fromDispatch = false): void {
    if (this.readOnly()) {
      return;
    }
    this.buyerFormError.set('');
    this.addCompanyFromDispatch.set(fromDispatch);
    this.editingBuyerId.set(buyer.id);
    this.buyerForm.reset({
      companyName: buyer.company_name,
      contactPerson: buyer.contact_person,
      location: buyer.location,
      contactMobile: buyer.contact_mobile ?? '',
    });
    this.addCompanyModalOpen.set(true);
  }

  protected cancelCompanyEdit(): void {
    this.buyerFormError.set('');
    this.resetBuyerForm();
  }

  protected closeAddCompanyModal(): void {
    if (this.busy()) {
      return;
    }
    this.addCompanyModalOpen.set(false);
    this.editingBuyerId.set(null);
    this.buyerFormError.set('');
  }

  protected async saveCompany(): Promise<void> {
    if (this.readOnly()) {
      return;
    }
    this.buyerFormError.set('');
    if (this.buyerForm.invalid) {
      this.buyerForm.markAllAsTouched();
      return;
    }
    const value = this.buyerForm.getRawValue();
    const buyerInput: UpdateDispatchBuyerInput = {
      companyName: value.companyName.trim(),
      contactPerson: value.contactPerson.trim(),
      location: value.location.trim(),
      contactMobile: value.contactMobile.trim() || null,
    };
    this.busy.set(true);
    try {
      const editingBuyerId = this.editingBuyerId();
      const buyer = editingBuyerId
        ? await this.exportService.updateDispatchBuyer(editingBuyerId, buyerInput)
        : await this.exportService.createDispatchBuyer({
          farmId: this.farmId(),
          ...buyerInput,
        });
      this.buyers.update((buyers) => [
        buyer,
        ...buyers.filter((item) => item.id !== buyer.id),
      ]);
      if (!editingBuyerId && this.addCompanyFromDispatch()) {
        this.dispatchForm.controls.buyerId.setValue(buyer.id);
      }
      this.resetBuyerForm();
      this.notifications.success(editingBuyerId ? 'Company updated.' : 'Company saved.');
      try {
        this.buyers.set(await this.exportService.getDispatchBuyers(this.farmId()));
      } catch (error) {
        const detail = error instanceof Error ? error.message : 'Unknown refresh error.';
        const action = editingBuyerId ? 'updated' : 'saved';
        this.notifications.error(`Company ${action}, but the buyer list could not be refreshed: ${detail}`);
      }
    } catch (error) {
      this.buyerFormError.set(error instanceof Error ? error.message : 'Could not save this company.');
    } finally {
      this.busy.set(false);
    }
  }

  protected setGrade(grade: string): void {
    if (this.isSupportedGrade(grade)) {
      this.stockForm.controls.gradeName.setValue(grade);
    }
  }

  protected openStockModal(): void {
    if (this.readOnly()) {
      return;
    }
    this.clearMessages();
    this.stockForm.reset({
      harvestDate: getTodayDate(),
      chunkId: '',
      plantationId: '',
      gradeName: 'Grade A',
      totalBoxes: 1,
      totalWeightKg: 0,
      notes: '',
    });
    this.stockModalOpen.set(true);
  }

  protected closeStockModal(): void {
    if (this.busy()) {
      return;
    }
    this.stockModalOpen.set(false);
    this.clearMessages();
  }

  protected async saveStock(): Promise<void> {
    if (this.readOnly()) {
      return;
    }
    this.clearMessages();
    if (this.stockForm.invalid) {
      this.stockForm.markAllAsTouched();
      return;
    }
    const value = this.stockForm.getRawValue();
    if (!this.isSupportedGrade(value.gradeName)) {
      this.errorMessage.set('Select Grade A, Grade B, or Grade C.');
      return;
    }
    const plantation = this.plantations().find((item) => item.id === value.plantationId);
    const chunk = this.activeChunks().find((item) => item.id === value.chunkId);
    if (!plantation || !chunk) {
      this.errorMessage.set('Select an active chunk and one of its plantations.');
      return;
    }
    this.busy.set(true);
    try {
      await this.exportService.createHarvestBatch({
        farmId: this.farmId(),
        chunkId: value.chunkId,
        plantationId: plantation.id,
        cropName: plantation.plant_name,
        gradeName: value.gradeName,
        harvestDate: value.harvestDate,
        totalBoxes: value.totalBoxes,
        totalWeightKg: value.totalWeightKg,
        notes: value.notes.trim() || null,
      });
      this.stockModalOpen.set(false);
      const loaded = await this.loadData();
      await this.loadPackagingStock();
      if (loaded) {
        this.notifications.success('Packed stock saved.');
      }
    } catch (error) {
      this.errorMessage.set(error instanceof Error ? error.message : 'Could not save packed stock.');
    } finally {
      this.busy.set(false);
    }
  }

  protected openDispatchModal(): void {
    if (this.readOnly()) {
      return;
    }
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

  protected toggleStockGroup(groupKey: string): void {
    this.expandedStockGroups.update((expanded) => {
      const next = new Set(expanded);
      if (next.has(groupKey)) {
        next.delete(groupKey);
      } else {
        next.add(groupKey);
      }
      return next;
    });
  }

  protected isStockGroupExpanded(groupKey: string): boolean {
    return this.expandedStockGroups().has(groupKey);
  }

  protected groupKeyForItem(group: GroupedStockItem): string {
    return this.stockGroupKey(group.cropName, group.gradeName);
  }

  protected supportedGradeName(value: string): string | null {
    const grade = value.trim().replace(/\s+/g, ' ').toLowerCase();
    return grade === 'grade a' ? 'Grade A' : grade === 'grade b' ? 'Grade B' : grade === 'grade c' ? 'Grade C' : null;
  }

  private stockGroupKey(cropName: string, gradeName: string): string {
    return JSON.stringify([cropName.trim().toLowerCase(), gradeName.trim().toLowerCase()]);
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

  private resetBuyerForm(): void {
    this.editingBuyerId.set(null);
    this.buyerForm.reset({
      companyName: '',
      contactPerson: '',
      location: '',
      contactMobile: '',
    });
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
