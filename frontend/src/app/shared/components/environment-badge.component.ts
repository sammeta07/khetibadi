import { Component, Input } from '@angular/core';
import { environment } from '../../../environments/environment';

@Component({
  selector: 'app-environment-badge',
  standalone: true,
  template: `
    @if (environmentName === 'test') {
      <span class="environment-badge environment-badge-test">TEST</span>
    } @else if (environmentName === 'stage') {
      <span class="environment-badge environment-badge-stage">STAGE</span>
    }
  `,
  styles: `
    :host {
      display: inline-flex;
      align-items: center;
    }

    .environment-badge {
      display: inline-flex;
      align-items: center;
      font-size: 10px;
      font-weight: 700;
      padding: 2px 6px;
      border-radius: 999px;
      letter-spacing: 0.5px;
      line-height: 1.2;
      white-space: nowrap;
    }

    .environment-badge-test {
      background: #fff1d6;
      color: #8a5200;
    }

    .environment-badge-stage {
      background: #e7f0ff;
      color: #315b99;
    }
  `,
})
export class EnvironmentBadgeComponent {
  @Input() environmentName = environment.envName;
}
