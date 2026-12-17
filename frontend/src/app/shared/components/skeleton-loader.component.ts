import { Component, inject, Input } from '@angular/core';
import type { SkeletonVariant } from './skeleton-loader.models';
import { SkeletonLoaderService } from './skeleton-loader.service';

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
  private readonly skeletonLoaderService = inject(SkeletonLoaderService);

  @Input() variant: SkeletonVariant = 'dashboard';

  protected get loadingLabel(): string {
    return this.skeletonLoaderService.getLoadingLabel(this.variant);
  }
}
