import { Component } from '@angular/core';
import { FarmsHubContentComponent } from './farms-hub-content.component';
import type { FarmsHubTab } from './farms-hub-content.models';

abstract class FarmsHubTabPage {
  abstract readonly tab: FarmsHubTab;
  readonly invitationTab: 'received' | 'sent' | null = null;
}

@Component({
  selector: 'app-owned-farms',
  standalone: true,
  imports: [FarmsHubContentComponent],
  templateUrl: './farms-hub-tab-page.component.html',
  styleUrl: './farms-hub-tab-page.component.scss',
})
export class OwnedFarmsComponent extends FarmsHubTabPage {
  readonly tab: FarmsHubTab = 'owned';
}

@Component({
  selector: 'app-supervised-farms',
  standalone: true,
  imports: [FarmsHubContentComponent],
  templateUrl: './farms-hub-tab-page.component.html',
  styleUrl: './farms-hub-tab-page.component.scss',
})
export class SupervisedFarmsComponent extends FarmsHubTabPage {
  readonly tab: FarmsHubTab = 'supervised';
}

@Component({
  selector: 'app-received-invitations',
  standalone: true,
  imports: [FarmsHubContentComponent],
  templateUrl: './farms-hub-tab-page.component.html',
  styleUrl: './farms-hub-tab-page.component.scss',
})
export class ReceivedInvitationsComponent extends FarmsHubTabPage {
  readonly tab: FarmsHubTab = 'invitations';
  override readonly invitationTab = 'received';
}

@Component({
  selector: 'app-sent-invitations',
  standalone: true,
  imports: [FarmsHubContentComponent],
  templateUrl: './farms-hub-tab-page.component.html',
  styleUrl: './farms-hub-tab-page.component.scss',
})
export class SentInvitationsComponent extends FarmsHubTabPage {
  readonly tab: FarmsHubTab = 'invitations';
  override readonly invitationTab = 'sent';
}
