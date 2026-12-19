import { Injectable } from '@angular/core';
import type { SkeletonVariant } from './skeleton-loader.models';

@Injectable({ providedIn: 'root' })
export class SkeletonLoaderService {
  getLoadingLabel(variant: SkeletonVariant): string {
    const labels: Record<SkeletonVariant, string> = {
      dashboard: 'Loading dashboard',
      workspace: 'Loading farm workspace',
      daily: 'Loading chunks and fertilizers',
      chunks: 'Loading chunks',
      fertilizers: 'Loading fertilizers',
      report: 'Loading report',
    };
    return labels[variant] ?? 'Loading';
  }
}