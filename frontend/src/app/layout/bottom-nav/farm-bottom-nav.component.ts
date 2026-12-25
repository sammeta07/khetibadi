import { Component, input } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';

export interface BottomNavItem {
  label: string;
  path: string | readonly string[];
  icon: 'store' | 'workers' | 'workspace' | 'insights' | 'reports';
}

@Component({
  selector: 'app-farm-bottom-nav',
  standalone: true,
  imports: [RouterLink, RouterLinkActive],
  templateUrl: './farm-bottom-nav.component.html',
  styleUrl: './farm-bottom-nav.component.scss',
})
export class FarmBottomNavComponent {
  readonly items = input.required<readonly BottomNavItem[]>();
}
