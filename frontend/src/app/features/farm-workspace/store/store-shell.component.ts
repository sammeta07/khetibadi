import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { FarmSubnavComponent, type FarmSubnavItem } from '../../../shared/components/farm-subnav/farm-subnav.component';

@Component({
  selector: 'app-store-shell',
  standalone: true,
  imports: [FarmSubnavComponent, RouterOutlet],
  templateUrl: './store-shell.component.html',
  styleUrl: './store-shell.component.scss',
})
export class StoreShellComponent {
  protected readonly items: readonly FarmSubnavItem[] = [
    { label: 'Buyers', path: 'buyers' },
    { label: 'Suppliers', path: 'suppliers' },
    { label: 'Godown', path: 'godown' },
    { label: 'Bills', path: 'bills' },
  ];
}
