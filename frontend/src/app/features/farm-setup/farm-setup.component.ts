import { Component, OnInit, inject } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthStateService } from '../../core/auth/auth-state.service';
import { ConfirmDialogComponent } from '../../shared/dialogs/confirm-dialog/confirm-dialog.component';
import { EmptyStateComponent } from '../../shared/components/empty-state/empty-state.component';
import { DigitsOnlyDirective } from '../../shared/directives/digits-only.directive';
import { NormalizeTextDirective } from '../../shared/directives/normalize-text.directive';
import { Farm, FarmMasterData } from '../../shared/models/farm.models';
import { AppUser } from '../../shared/models/user.models';
import { FarmWorkerSummary } from '../../shared/models/worker.models';
import { SmartTitleCasePipe } from '../../shared/pipes/smart-title-case.pipe';
import { FertilizerDraft } from './farm-setup.models';
import { FarmSetupService } from './farm-setup.service';

@Component({
  selector: 'app-farm-setup',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    ConfirmDialogComponent,
    EmptyStateComponent,
    DigitsOnlyDirective,
    NormalizeTextDirective,
    SmartTitleCasePipe,
  ],
  templateUrl: './farm-setup.component.html',
  styleUrl: './farm-setup.component.scss',
})
export class FarmSetupComponent implements OnInit {
  private readonly fb = inject(FormBuilder).nonNullable;
  private readonly setupService = inject(FarmSetupService);
  private readonly authState = inject(AuthStateService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private user: AppUser | null = null;

  protected readonly farmForm = this.fb.group({
    farmName: ['', [Validators.required, Validators.pattern(/\S/), Validators.maxLength(150)]],
    location: ['', [Validators.required, Validators.pattern(/\S/), Validators.maxLength(150)]],
    totalArea: [null as number | null, [Validators.required, Validators.min(0.01)]],
  });
  protected readonly fertilizerForm = this.fb.group({
    name: ['', [Validators.required, Validators.maxLength(100)]],
    defaultUnit: ['kg', Validators.required],
  });
  protected readonly workerForm = this.fb.group({
    email: ['', [Validators.required, Validators.email, Validators.maxLength(150)]],
  });

  protected farm: Farm | null = null;
  protected masterData: FarmMasterData | null = null;
  protected addedFertilizers: FertilizerDraft[] = [];
  protected plotCodes = '';
  protected rangeStartPrefix = '';
  protected rangeStartNumber = '';
  protected rangeEndPrefix = '';
  protected rangeEndNumber = '';
  protected errorMessage = '';
  protected successMessage = '';
  protected busy = false;
  protected pendingWorkerRemoval: FarmWorkerSummary | null = null;

  ngOnInit(): void {
    this.user = this.authState.user();
    if (this.user) {
      this.patchUser();
    }
    if (this.route.snapshot.data['mode'] === 'manage') {
      this.farm = this.authState.activeFarm();
      void this.loadMasterData().catch((error: unknown) => {
        this.errorMessage = error instanceof Error ? error.message : 'Could not load farm data.';
      });
    }
  }

  protected get activeWorkers(): FarmWorkerSummary[] {
    return this.masterData?.workers.filter((worker) => worker.is_active) ?? [];
  }

  protected get inactiveWorkers(): FarmWorkerSummary[] {
    return this.masterData?.workers.filter((worker) => !worker.is_active) ?? [];
  }

  protected async registerFarm(): Promise<void> {
    this.clearMessages();
    const value = this.farmForm.getRawValue();
    const totalArea = value.totalArea;
    if (this.farmForm.invalid || totalArea === null) {
      this.farmForm.markAllAsTouched();
      return;
    }
    this.busy = true;
    try {
      const result = await this.setupService.createFarm({
        farmName: value.farmName.trim(),
        location: value.location.trim(),
        totalArea,
      });
      this.farm = result;
      this.farmForm.controls.farmName.reset('');
      this.farmForm.controls.location.reset('');
      this.farmForm.controls.totalArea.reset(null);
      const currentUser = this.authState.user();
      if (currentUser) {
        this.authState.setUser({
          ...currentUser,
          ownedFarms: [...currentUser.ownedFarms, result],
        });
      }
      this.authState.setActiveFarmId(result.id);
      this.authState.setRegistrationMobile('');
      await this.loadMasterData();
      this.successMessage = 'Farm registered. Add plots and fertilizers next.';
    } catch (error) {
      this.errorMessage = error instanceof Error ? error.message : 'Could not register the farm.';
    } finally {
      this.busy = false;
    }
  }

  protected addFertilizer(): void {
    this.clearMessages();
    if (this.fertilizerForm.invalid) {
      this.fertilizerForm.markAllAsTouched();
      return;
    }
    const value = this.fertilizerForm.getRawValue();
    const name = value.name.trim();
    if (this.addedFertilizers.some((item) => item.name.toLowerCase() === name.toLowerCase())) {
      this.errorMessage = 'That fertilizer is already in the list.';
      return;
    }
    this.addedFertilizers = [
      ...this.addedFertilizers,
      { name, default_unit: value.defaultUnit },
    ];
    this.fertilizerForm.reset({ name: '', defaultUnit: 'kg' });
  }

  protected removeFertilizer(index: number): void {
    this.addedFertilizers = this.addedFertilizers.filter((_, itemIndex) => itemIndex !== index);
  }

  protected async saveMasters(): Promise<void> {
    if (!this.farm) {
      return;
    }
    this.clearMessages();
    const plots = this.buildPlotCodes();
    if (!plots) {
      return;
    }
    if (plots.length === 0 && this.addedFertilizers.length === 0) {
      this.errorMessage = 'Add plot codes or at least one fertilizer before saving.';
      return;
    }
    this.busy = true;
    try {
      await this.setupService.setupFarmMasters(this.farm.id, plots, this.addedFertilizers);
      this.plotCodes = '';
      this.rangeStartPrefix = '';
      this.rangeStartNumber = '';
      this.rangeEndPrefix = '';
      this.rangeEndNumber = '';
      this.addedFertilizers = [];
      await this.loadMasterData();
      this.successMessage = 'Farm master data saved.';
    } catch (error) {
      this.errorMessage = error instanceof Error ? error.message : 'Could not save farm master data.';
    } finally {
      this.busy = false;
    }
  }

  protected async addWorker(): Promise<void> {
    if (!this.farm) {
      return;
    }
    this.clearMessages();
    if (this.workerForm.invalid) {
      this.workerForm.markAllAsTouched();
      return;
    }
    this.busy = true;
    try {
      const value = this.workerForm.getRawValue();
      await this.setupService.addWorker({
        farmId: this.farm.id,
        workerName: value.email.trim(),
        workerMobile: value.email.trim(),
      });
      this.workerForm.reset({ email: '' });
      await this.loadMasterData();
      this.successMessage = 'Worker added to this farm.';
    } catch (error) {
      this.errorMessage = error instanceof Error ? error.message : 'Could not add worker.';
    } finally {
      this.busy = false;
    }
  }

  protected async setWorkerActive(worker: FarmWorkerSummary, isActive: boolean): Promise<void> {
    if (!this.farm) {
      return;
    }
    this.clearMessages();
    try {
      await this.setupService.setWorkerActive(this.farm.id, worker.id, isActive);
      await this.loadMasterData();
      if (!isActive) {
        this.successMessage = 'Worker access removed.';
      }
    } catch (error) {
      this.errorMessage = error instanceof Error ? error.message : 'Could not update worker access.';
    }
  }

  protected async setPlotActive(plotId: string, isActive: boolean): Promise<void> {
    if (!this.farm) {
      return;
    }
    this.clearMessages();
    try {
      await this.setupService.setPlotActive(this.farm.id, plotId, isActive);
      await this.loadMasterData();
      this.successMessage = isActive ? 'Chunk activated.' : 'Chunk deactivated.';
    } catch (error) {
      this.errorMessage = error instanceof Error ? error.message : 'Could not update plot access.';
    }
  }

  protected async setFertilizerActive(fertilizerId: string, isActive: boolean): Promise<void> {
    if (!this.farm) {
      return;
    }
    this.clearMessages();
    try {
      await this.setupService.setFertilizerActive(this.farm.id, fertilizerId, isActive);
      await this.loadMasterData();
      this.successMessage = isActive ? 'Fertilizer activated.' : 'Fertilizer deactivated.';
    } catch (error) {
      this.errorMessage = error instanceof Error ? error.message : 'Could not update fertilizer access.';
    }
  }

  protected requestWorkerRemoval(worker: FarmWorkerSummary): void {
    this.pendingWorkerRemoval = worker;
  }

  protected cancelWorkerRemoval(): void {
    this.pendingWorkerRemoval = null;
  }

  protected confirmWorkerRemoval(): void {
    const worker = this.pendingWorkerRemoval;
    this.pendingWorkerRemoval = null;
    if (worker) {
      void this.setWorkerActive(worker, false);
    }
  }

  protected finishSetup(): void {
    void this.router.navigate(['/farms', 'managed']);
  }

  private async loadMasterData(): Promise<void> {
    if (!this.farm) {
      return;
    }
    this.masterData = await this.setupService.getFarmMasterData(this.farm.id);
  }

  private buildPlotCodes(): string[] | null {
    const raw = this.plotCodes.trim();
    const startPrefix = this.rangeStartPrefix.trim().replace(/\s+/g, '');
    const startNumber = this.rangeStartNumber.trim();
    const endPrefix = this.rangeEndPrefix.trim().replace(/\s+/g, '');
    const endNumber = this.rangeEndNumber.trim();
    if (startPrefix || startNumber || endPrefix || endNumber) {
      if (
        !/^[A-Za-z]+$/.test(startPrefix) ||
        !/^\d+$/.test(startNumber) ||
        !/^[A-Za-z]+$/.test(endPrefix) ||
        !/^\d+$/.test(endNumber) ||
        startPrefix.toLowerCase() !== endPrefix.toLowerCase()
      ) {
        this.errorMessage = 'Use a matching range such as C1 to C10.';
        return null;
      }
      const firstNumber = Number(startNumber);
      const lastNumber = Number(endNumber);
      if (lastNumber < firstNumber || lastNumber - firstNumber > 199) {
        this.errorMessage = 'The range must be ascending and contain no more than 200 plots.';
        return null;
      }
      const width = Math.max(startNumber.length, endNumber.length);
      return Array.from({ length: lastNumber - firstNumber + 1 }, (_, index) =>
        `${startPrefix.toUpperCase()}${String(firstNumber + index).padStart(width, '0')}`,
      );
    }
    const codes = [...new Set(raw.split(',').map((code) => code.trim()).filter(Boolean))];
    if (codes.some((code) => !/^[A-Za-z]+\d+$/.test(code))) {
      this.errorMessage = 'Use chunk codes such as C1, C2, C3.';
      return null;
    }
    return codes.map((code) => code.toUpperCase());
  }

  private patchUser(): void {
    this.farmForm.patchValue({
      farmName: '',
      location: '',
      totalArea: null,
    });
  }

  private clearMessages(): void {
    this.errorMessage = '';
    this.successMessage = '';
  }
}
