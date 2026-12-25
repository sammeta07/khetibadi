import { Component, computed, inject } from '@angular/core';
import { FarmWorkspaceComponent } from '../shell/farm-workspace.component';
import { FarmWorkersComponent } from '../../dashboard/farm-workers/farm-workers.component';
import type { WorkersSection } from '../../dashboard/farm-workers/farm-workers.models';

abstract class WorkersSubtabPage {
  protected readonly workspace = inject(FarmWorkspaceComponent);
  protected readonly readOnly = computed(() => this.workspace.role() === 'OWNER');
  abstract readonly section: WorkersSection;
}

@Component({
  selector: 'app-workers-attendance',
  standalone: true,
  imports: [FarmWorkersComponent],
  templateUrl: './workers-subtab-page.component.html',
  styleUrl: './workers-subtab-page.component.scss',
})
export class WorkersAttendanceComponent extends WorkersSubtabPage {
  readonly section: WorkersSection = 'attendance';
}

@Component({
  selector: 'app-workers-register',
  standalone: true,
  imports: [FarmWorkersComponent],
  templateUrl: './workers-subtab-page.component.html',
  styleUrl: './workers-subtab-page.component.scss',
})
export class WorkersRegisterComponent extends WorkersSubtabPage {
  readonly section: WorkersSection = 'register';
}

@Component({
  selector: 'app-workers-ledger',
  standalone: true,
  imports: [FarmWorkersComponent],
  templateUrl: './workers-subtab-page.component.html',
  styleUrl: './workers-subtab-page.component.scss',
})
export class WorkersLedgerComponent extends WorkersSubtabPage {
  readonly section: WorkersSection = 'ledger';
}

@Component({
  selector: 'app-workers-directory',
  standalone: true,
  imports: [FarmWorkersComponent],
  templateUrl: './workers-subtab-page.component.html',
  styleUrl: './workers-subtab-page.component.scss',
})
export class WorkersDirectoryComponent extends WorkersSubtabPage {
  readonly section: WorkersSection = 'workers';
}
