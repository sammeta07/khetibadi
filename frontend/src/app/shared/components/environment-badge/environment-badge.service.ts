import { Injectable } from '@angular/core';
import type { EnvironmentBadgeModel } from './environment-badge.models';

@Injectable({ providedIn: 'root' })
export class EnvironmentBadgeService {
  getBadge(environmentName: string | null | undefined): EnvironmentBadgeModel | null {
    const normalized = environmentName?.trim().toLowerCase();
    if (normalized === 'test') {
      return { label: 'TEST', variant: 'test' };
    }
    if (normalized === 'stage') {
      return { label: 'STAGE', variant: 'stage' };
    }
    return null;
  }
}