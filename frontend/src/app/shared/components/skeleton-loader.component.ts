import { Component, Input } from '@angular/core';

export type SkeletonVariant =
  | 'dashboard'
  | 'workspace'
  | 'daily'
  | 'chunks'
  | 'fertilizers'
  | 'report';

@Component({
  selector: 'app-skeleton-loader',
  standalone: true,
  templateUrl: './skeleton-loader.component.html',
  styleUrl: './skeleton-loader.component.scss',
  host: {
    role: 'status',
    'aria-busy': 'true',
    '[attr.aria-label]': 'loadingLabel',
  },
})
export class SkeletonLoaderComponent {
  @Input() variant: SkeletonVariant = 'dashboard';

  protected get loadingLabel(): string {
    const labels: Record<SkeletonVariant, string> = {
      dashboard: 'Loading dashboard',
      workspace: 'Loading farm workspace',
      daily: 'Loading chunks and fertilizers',
      chunks: 'Loading chunks',
      fertilizers: 'Loading fertilizers',
      report: 'Loading report',
    };
    return labels[this.variant];
  }
}
