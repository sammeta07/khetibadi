import { Component } from '@angular/core';
import { FarmWorkspaceTabComponent } from '../workspace-tab/farm-workspace-tab.component';

@Component({
  selector: 'app-workspace-entry',
  standalone: true,
  imports: [FarmWorkspaceTabComponent],
  templateUrl: './workspace-subtab-page.component.html',
  styleUrl: './workspace-subtab-page.component.scss',
})
export class WorkspaceEntryComponent {}

@Component({
  selector: 'app-workspace-stock',
  standalone: true,
  imports: [FarmWorkspaceTabComponent],
  templateUrl: './workspace-subtab-page.component.html',
  styleUrl: './workspace-subtab-page.component.scss',
})
export class WorkspaceStockComponent {}

@Component({
  selector: 'app-workspace-dispatch',
  standalone: true,
  imports: [FarmWorkspaceTabComponent],
  templateUrl: './workspace-subtab-page.component.html',
  styleUrl: './workspace-subtab-page.component.scss',
})
export class WorkspaceDispatchComponent {}
