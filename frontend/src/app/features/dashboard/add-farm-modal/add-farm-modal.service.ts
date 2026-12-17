import { inject, Injectable } from '@angular/core';
import { NotificationService } from '../../../core/notifications/notification.service';
import type { Farm } from '../../../shared/models/farm.models';
import type { RegisterFarmInput } from '../../farm-setup/farm-setup.models';
import { FarmsDataService } from '../../farms/data-access/farms-data.service';
import type { AddFarmModalFormValue, AddFarmModalInput } from './add-farm-modal.models';

@Injectable({ providedIn: 'root' })
export class AddFarmModalService {
  private readonly farmsData = inject(FarmsDataService);
  private readonly notifications = inject(NotificationService);

  toInput(value: AddFarmModalFormValue & { totalArea: number }): AddFarmModalInput {
    return {
      farmName: value.farmName.trim(),
      location: value.location.trim(),
      totalArea: value.totalArea,
    };
  }

  async saveFarm(farm: Farm | null, input: AddFarmModalInput): Promise<void> {
    const request: RegisterFarmInput = input;
    if (farm) {
      await this.farmsData.updateFarm(farm.id, request);
      this.notifications.success('Farm details updated.');
      return;
    }

    await this.farmsData.createFarm(request);
    this.notifications.success('Farm created successfully.');
  }

  notifyError(farm: Farm | null, error: unknown): void {
    this.notifications.error(
      error instanceof Error ? error.message : `Could not ${farm ? 'update' : 'create'} farm.`,
    );
  }
}
