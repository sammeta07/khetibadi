import { Component, inject, Input } from '@angular/core';
import { environment } from '../../../../environments/environment';
import type { EnvironmentBadgeModel } from './environment-badge.models';
import { EnvironmentBadgeService } from './environment-badge.service';

@Component({
  selector: 'app-environment-badge',
  standalone: true,
  templateUrl: './environment-badge.component.html',
  styleUrl: './environment-badge.component.scss',
})
export class EnvironmentBadgeComponent {
  private readonly environmentBadgeService = inject(EnvironmentBadgeService);

  @Input() environmentName = environment.envName;

  get badge(): EnvironmentBadgeModel | null {
    return this.environmentBadgeService.getBadge(this.environmentName);
  }
}
