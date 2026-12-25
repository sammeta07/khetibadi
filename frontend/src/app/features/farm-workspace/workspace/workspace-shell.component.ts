import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { FarmSubnavComponent, type FarmSubnavItem } from '../../../shared/components/farm-subnav/farm-subnav.component';

@Component({
  selector: 'app-workspace-shell',
  standalone: true,
  imports: [FarmSubnavComponent, RouterOutlet],
  templateUrl: './workspace-shell.component.html',
  styleUrl: './workspace-shell.component.scss',
})
export class WorkspaceShellComponent {
  protected readonly items: readonly FarmSubnavItem[] = [
    { label: 'Entry', path: 'entry' },
    { label: 'Stock', path: 'stock' },
    { label: 'Dispatch', path: 'dispatch' },
  ];
}
