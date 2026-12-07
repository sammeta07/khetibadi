import { CommonModule } from '@angular/common';
import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { FormArray, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { NotificationService } from '../../core/notifications/notification.service';
import { Plot } from '../../shared/models/domain.models';
import { SmartTitleCasePipe } from '../../shared/pipes/smart-title-case.pipe';
import { getTodayDate } from '../../shared/utils/local-date.util';
import { ChunkPlantation } from './farm-workspace.service';
import {
  CreateExportDispatchInput,
  DispatchBuyer,
  DispatchPaymentStatus,
  ExportDispatch,
  ExportDispatchService,
  HarvestBatch,
} from './export-dispatch.service';

type ExportTab = 'stock' | 'dispatches';
type DispatchItemForm = FormGroup<{
  harvestBatchId: FormControl<string>;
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

  private readonly exportService = inject(ExportDispatchService);
  private readonly notifications = inject(NotificationService);
  private loadRequestId = 0;

  protected readonly activeTab = signal<ExportTab>('stock');
  protected readonly loading = signal(true);
  protected readonly busy = signal(false);
  protected readonly stockModalOpen = signal(false);
  protected readonly dispatchModalOpen = signal(false);
  protected readonly addCompanyModalOpen = signal(false);
  protected readonly addCompanyFromDispatch = signal(false);
  protected readonly paymentEditId = signal<string | null>(null);
  protected readonly errorMessage = signal('');
  protected readonly buyerFormError = signal('');
  protected readonly buyers = signal<DispatchBuyer[]>([]);
  protected readonly batches = signal<HarvestBatch[]>([]);
  protected readonly dispatches = signal<ExportDispatch[]>([]);
  protected readonly activeChunks = computed(() =>
    this.chunks().filter((chunk) => chunk.is_active && !chunk.isDisabled),
  );
  protected readonly availableBatches = computed(() =>
    this.batches().filter((batch) => batch.remaining_boxes > 0 && batch.remaining_weight_kg > 0),
  );
  protected readonly availableBoxes = computed(() =>
    this.availableBatches().reduce((total, batch) => total + batch.remaining_boxes, 0),
  );
  protected readonly availableWeight = computed(() =>
    this.availableBatches().reduce((total, batch) => total + batch.remaining_weight_kg, 0),
  );
  protected readonly totalDispatched = computed(() =>
    this.dispatches().reduce((total, dispatch) => total + dispatch.total_amount, 0),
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
    gradeName: new FormControl('Grade A', { nonNullable: true, validators: [Validators.required, Validators.maxLength(80)] }),
    totalBoxes: new FormControl(1, { nonNullable: true, validators: [Validators.required, Validators.min(1)] }),
    totalWeightKg: new FormControl(0, { nonNullable: true, validators: [Validators.required, Validators.min(0.01)] }),
    notes: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(2000)] }),
  });

  protected readonly dispatchForm = new FormGroup({
    dispatchDate: new FormControl(getTodayDate(), { nonNullable: true, validators: [Validators.required] }),
    buyerId: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    paymentStatus: new FormControl<DispatchPaymentStatus>('PENDING', { nonNullable: true }),
    amountReceived: new FormControl(0, { nonNullable: true, validators: [Validators.required, Validators.min(0)] }),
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
    amountReceived: new FormControl(0, { nonNullable: true, validators: [Validators.required, Validators.min(0)] }),
    paymentStatus: new FormControl<DispatchPaymentStatus>('PENDING', { nonNullable: true }),
  });

  ngOnInit(): void {
    void this.loadData();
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

  protected onStockChunkChange(): void {
    this.stockForm.controls.plantationId.reset('');
  }

  protected selectedBuyer(): DispatchBuyer | null {
    const buyerId = this.dispatchForm.controls.buyerId.value;
    return this.buyers().find((buyer) => buyer.id === buyerId) ?? null;
  }

  protected openAddCompanyModal(fromDispatch = false): void {
    this.buyerFormError.set('');
    this.addCompanyFromDispatch.set(fromDispatch);
    this.buyerForm.reset({
      companyName: '',
      contactPerson: '',
      location: '',
      contactMobile: '',
    });
    this.addCompanyModalOpen.set(true);
  }

  protected closeAddCompanyModal(): void {
    if (this.busy()) {
      return;
    }
    this.addCompanyModalOpen.set(false);
    this.buyerFormError.set('');
  }

  protected async saveCompany(): Promise<void> {
    this.buyerFormError.set('');
    if (this.buyerForm.invalid) {
      this.buyerForm.markAllAsTouched();
      return;
    }
    const value = this.buyerForm.getRawValue();
    this.busy.set(true);
    try {
      const buyer = await this.exportService.createDispatchBuyer({
        farmId: this.farmId(),
        companyName: value.companyName.trim(),
        contactPerson: value.contactPerson.trim(),
        location: value.location.trim(),
        contactMobile: value.contactMobile.trim() || null,
      });
      this.buyers.update((buyers) => [
        buyer,
        ...buyers.filter((item) => item.id !== buyer.id),
      ]);
      if (this.addCompanyFromDispatch()) {
        this.dispatchForm.controls.buyerId.setValue(buyer.id);
      }
      this.addCompanyModalOpen.set(false);
      this.addCompanyFromDispatch.set(false);
      this.notifications.success('Company saved.');
      try {
        this.buyers.set(await this.exportService.getDispatchBuyers(this.farmId()));
      } catch (error) {
        const detail = error instanceof Error ? error.message : 'Unknown refresh error.';
        this.notifications.error(`Company saved, but the buyer list could not be refreshed: ${detail}`);
      }
    } catch (error) {
      this.buyerFormError.set(error instanceof Error ? error.message : 'Could not save this company.');
    } finally {
      this.busy.set(false);
    }
  }

  protected setGrade(grade: string): void {
    this.stockForm.controls.gradeName.setValue(grade);
  }

  protected openStockModal(): void {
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
    this.clearMessages();
    if (this.stockForm.invalid) {
      this.stockForm.markAllAsTouched();
      return;
    }
    const value = this.stockForm.getRawValue();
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
        gradeName: value.gradeName.trim(),
        harvestDate: value.harvestDate,
        totalBoxes: value.totalBoxes,
        totalWeightKg: value.totalWeightKg,
        notes: value.notes.trim() || null,
      });
      this.stockModalOpen.set(false);
      const loaded = await this.loadData();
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
    this.clearMessages();
    this.dispatchForm.reset({
      dispatchDate: getTodayDate(),
      buyerId: '',
      paymentStatus: 'PENDING',
      amountReceived: 0,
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
    this.dispatchItems.push(new FormGroup({
      harvestBatchId: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
      boxesSold: new FormControl(1, { nonNullable: true, validators: [Validators.required, Validators.min(1)] }),
      weightKg: new FormControl(0, { nonNullable: true, validators: [Validators.required, Validators.min(0.01)] }),
      ratePerKg: new FormControl(0, { nonNullable: true, validators: [Validators.required, Validators.min(0.01)] }),
    }));
  }

  protected removeDispatchItem(index: number): void {
    if (this.dispatchItems.length > 1) {
      this.dispatchItems.removeAt(index);
      this.onDispatchTotalsChange();
    }
  }

  protected batchForItem(item: DispatchItemForm): HarvestBatch | undefined {
    const batchId = item.controls.harvestBatchId.value;
    return this.availableBatches().find((batch) => batch.id === batchId);
  }

  protected isBatchUsed(batchId: string, itemIndex: number): boolean {
    return this.dispatchItems.controls.some(
      (item, index) => index !== itemIndex && item.controls.harvestBatchId.value === batchId,
    );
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

  protected onDispatchPaymentStatusChange(): void {
    const status = this.dispatchForm.controls.paymentStatus.value;
    const total = this.grandTotal();
    if (status === 'PENDING') {
      this.dispatchForm.controls.amountReceived.setValue(0);
    } else if (status === 'PAID') {
      this.dispatchForm.controls.amountReceived.setValue(total);
    } else if (total > 0.01) {
      this.dispatchForm.controls.amountReceived.setValue(this.roundMoney(total / 2));
    }
  }

  protected onDispatchTotalsChange(): void {
    const status = this.dispatchForm.controls.paymentStatus.value;
    const amountControl = this.dispatchForm.controls.amountReceived;
    const total = this.grandTotal();
    if (status === 'PENDING') {
      amountControl.setValue(0);
    } else if (status === 'PAID') {
      amountControl.setValue(total);
    } else if (total > 0.01 && (amountControl.value <= 0 || amountControl.value >= total)) {
      amountControl.setValue(this.roundMoney(total / 2));
    }
  }

  protected async saveDispatch(): Promise<void> {
    this.clearMessages();
    if (this.dispatchForm.invalid) {
      this.dispatchForm.markAllAsTouched();
      return;
    }
    const value = this.dispatchForm.getRawValue();
    if (!this.selectedBuyer()) {
      this.errorMessage.set('Select a saved company before creating the dispatch.');
      return;
    }
    const total = this.grandTotal();
    const amountReceived = this.roundMoney(value.amountReceived);
    if (this.expectedPaymentStatus(amountReceived, total) !== value.paymentStatus) {
      this.errorMessage.set('Payment status must match the amount received and dispatch total.');
      return;
    }
    const items = this.dispatchItems.controls.map((item) => ({
      harvestBatchId: item.controls.harvestBatchId.value,
      boxesSold: item.controls.boxesSold.value,
      weightKg: item.controls.weightKg.value,
      ratePerKg: item.controls.ratePerKg.value,
    }));
    this.busy.set(true);
    try {
      const input: CreateExportDispatchInput = {
        farmId: this.farmId(),
        buyerId: value.buyerId,
        dispatchDate: value.dispatchDate,
        amountReceived,
        paymentStatus: value.paymentStatus,
        notes: value.notes.trim() || null,
        items,
      };
      await this.exportService.createExportDispatch(input);
      this.dispatchModalOpen.set(false);
      const loaded = await this.loadData();
      if (loaded) {
        this.notifications.success('Dispatch saved and stock updated.');
      }
    } catch (error) {
      this.errorMessage.set(error instanceof Error ? error.message : 'Could not save this dispatch.');
    } finally {
      this.busy.set(false);
    }
  }

  protected startPaymentEdit(dispatch: ExportDispatch): void {
    this.errorMessage.set('');
    this.paymentEditId.set(dispatch.id);
    this.paymentForm.reset({
      amountReceived: dispatch.amount_received,
      paymentStatus: dispatch.payment_status,
    });
  }

  protected cancelPaymentEdit(): void {
    this.paymentEditId.set(null);
  }

  protected onPaymentEditStatusChange(dispatch: ExportDispatch): void {
    const status = this.paymentForm.controls.paymentStatus.value;
    if (status === 'PENDING') {
      this.paymentForm.controls.amountReceived.setValue(0);
    } else if (status === 'PAID') {
      this.paymentForm.controls.amountReceived.setValue(dispatch.total_amount);
    }
  }

  protected async savePayment(dispatch: ExportDispatch): Promise<void> {
    this.errorMessage.set('');
    const value = this.paymentForm.getRawValue();
    const amountReceived = this.roundMoney(value.amountReceived);
    if (this.paymentForm.invalid || this.expectedPaymentStatus(amountReceived, dispatch.total_amount) !== value.paymentStatus) {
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

  private roundMoney(value: number): number {
    return Number((Number.isFinite(value) ? value : 0).toFixed(2));
  }

  private clearMessages(): void {
    this.errorMessage.set('');
  }
}
