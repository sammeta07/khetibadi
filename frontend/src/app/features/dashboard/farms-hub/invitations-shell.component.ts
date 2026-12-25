import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { FarmSubnavComponent, type FarmSubnavItem } from '../../../shared/components/farm-subnav/farm-subnav.component';
import { AuthStateService } from '../../../core/auth/auth-state.service';
import { FarmsHubHeaderComponent } from './farms-hub-header.component';
import { FarmsHubComponent } from './farms-hub.component';

@Component({
  selector: 'app-invitations-shell',
  standalone: true,
  imports: [FarmSubnavComponent, FarmsHubHeaderComponent, RouterOutlet],
  templateUrl: './invitations-shell.component.html',
  styleUrl: './invitations-shell.component.scss',
})
export class InvitationsShellComponent {
  private readonly hub = inject(FarmsHubComponent);
  protected readonly authState = inject(AuthStateService);

  protected get items(): readonly FarmSubnavItem[] {
    return [
      { label: 'Received', path: 'received', badge: this.hub.receivedInvitations.length },
      { label: 'Sent', path: 'sent', badge: this.hub.sentInvitations.length },
    ];
  }
}
