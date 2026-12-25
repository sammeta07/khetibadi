import { Component, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { EnvironmentBadgeComponent } from '../../shared/components/environment-badge/environment-badge.component';

@Component({
  selector: 'app-top-bar',
  standalone: true,
  imports: [RouterLink, EnvironmentBadgeComponent],
  templateUrl: './app-top-bar.component.html',
  styleUrl: './app-top-bar.component.scss',
})
export class AppTopBarComponent {
  readonly title = input('KhetiBadi');
  readonly logoutBusy = input(false);
  readonly logoutClick = output<void>();
  readonly settingsClick = output<void>();
}
