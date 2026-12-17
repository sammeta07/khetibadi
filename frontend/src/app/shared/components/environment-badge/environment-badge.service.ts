import { Injectable } from '@angular/core';
import type { EnvironmentBadgeModel } from './environment-badge.models';

@Injectable({ providedIn: 'root' })
export class EnvironmentBadgeService {
  getBadge(environmentName: string): EnvironmentBadgeModel | null {
    if (environmentName === 'test') {
      return { label: 'TEST', variant: 'test' };
    }
    if (environmentName === 'stage') {
      return { label: 'STAGE', variant: 'stage' };
    }
    return null;
  }
}
