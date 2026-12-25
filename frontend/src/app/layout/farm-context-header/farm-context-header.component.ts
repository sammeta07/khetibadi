import { Component, input, output } from '@angular/core';
import type { FarmOption } from '../../shared/models/farm.models';
import { SmartTitleCasePipe } from '../../shared/pipes/smart-title-case.pipe';
import type { FarmRoleBadge } from '../farm-shell/farm-shell.state';

export type { FarmRoleBadge } from '../farm-shell/farm-shell.state';

@Component({
  selector: 'app-farm-context-header',
  standalone: true,
  imports: [SmartTitleCasePipe],
  templateUrl: './farm-context-header.component.html',
  styleUrl: './farm-context-header.component.scss',
})
export class FarmContextHeaderComponent {
  readonly farmName = input('Select Farm');
  readonly roleBadge = input<FarmRoleBadge | null>(null);
  readonly switcherOpen = input(false);
  readonly farmOptions = input<readonly FarmOption[]>([]);
  readonly activeFarmId = input<string | null>(null);
  readonly backClick = output<void>();
  readonly toggleSwitcher = output<void>();
  readonly farmSelected = output<string>();
}
