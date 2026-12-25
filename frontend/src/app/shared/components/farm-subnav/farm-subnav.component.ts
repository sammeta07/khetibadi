import { Component, input } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';

export interface FarmSubnavItem {
  label: string;
  path: string | readonly string[];
  exact?: boolean;
  badge?: string | number;
}

@Component({
  selector: 'app-farm-subnav',
  standalone: true,
  imports: [RouterLink, RouterLinkActive],
  templateUrl: './farm-subnav.component.html',
  styleUrl: './farm-subnav.component.scss',
})
export class FarmSubnavComponent {
  readonly ariaLabel = input.required<string>();
  readonly items = input.required<readonly FarmSubnavItem[]>();
}
