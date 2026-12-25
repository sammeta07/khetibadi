import { Component, input, output } from '@angular/core';
import { SmartTitleCasePipe } from '../../../shared/pipes/smart-title-case.pipe';

@Component({
  selector: 'app-farms-hub-header',
  standalone: true,
  imports: [SmartTitleCasePipe],
  templateUrl: './farms-hub-header.component.html',
  styleUrl: './farms-hub-header.component.scss',
})
export class FarmsHubHeaderComponent {
  readonly userName = input('');
  readonly showAddFarm = input(true);
  readonly addFarmClick = output<void>();
}
