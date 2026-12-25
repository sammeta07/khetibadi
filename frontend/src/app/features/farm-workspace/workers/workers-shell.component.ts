import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { FarmSubnavComponent, type FarmSubnavItem } from '../../../shared/components/farm-subnav/farm-subnav.component';

@Component({
  selector: 'app-workers-shell',
  standalone: true,
  imports: [FarmSubnavComponent, RouterOutlet],
  templateUrl: './workers-shell.component.html',
  styleUrl: './workers-shell.component.scss',
})
export class WorkersShellComponent {
  protected readonly items: readonly FarmSubnavItem[] = [
    { label: 'Attendance', path: 'attendance' },
    { label: 'Register', path: 'register' },
    { label: 'Ledger', path: 'ledger' },
    { label: 'Workers', path: 'workers' },
  ];
}
