import { Injectable } from '@angular/core';
import { normalizeFarmId } from '../../../shared/utils/farm-id.util';

@Injectable({ providedIn: 'root' })
export class FarmWorkspaceTabService {
  farmIdFromRoute(routeFarmIds: readonly (string | null)[]): string | null {
    const routeFarmId = routeFarmIds.find((farmId) => farmId !== null) ?? null;
    return normalizeFarmId(routeFarmId);
  }
}
