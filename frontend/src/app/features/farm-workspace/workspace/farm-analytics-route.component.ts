import { Component, computed, inject } from '@angular/core';
import { FarmAnalyticsComponent } from '../../dashboard/farm-analytics/farm-analytics.component';
import { FarmWorkspaceComponent } from '../shell/farm-workspace.component';

@Component({
  selector: 'app-farm-analytics-route',
  standalone: true,
  imports: [FarmAnalyticsComponent],
  templateUrl: './farm-analytics-route.component.html',
  styleUrl: './farm-analytics-route.component.scss',
})
export class FarmAnalyticsRouteComponent {
  private readonly workspace = inject(FarmWorkspaceComponent);

  protected readonly farm = this.workspace.farm;
  protected readonly farmId = computed(() => this.farm()?.id ?? '');
  protected readonly role = computed(() => this.workspace.role() ?? 'SUPERVISOR');
  protected readonly members = computed(() =>
    this.workspace.insightsContext()?.members ?? this.workspace.members(),
  );
  protected readonly chunks = computed(() =>
    this.workspace.insightsContext()?.chunks ?? this.workspace.chunks(),
  );
  protected readonly insightsFarm = computed(() =>
    this.workspace.insightsContext()?.farm ?? this.farm(),
  );
}
