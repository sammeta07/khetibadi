import { Component, EventEmitter, HostBinding, inject, Input, Output } from '@angular/core';
import type { EmptyStateContent } from './empty-state.models';
import { EmptyStateService } from './empty-state.service';

@Component({
  selector: 'app-empty-state',
  standalone: true,
  templateUrl: './empty-state.component.html',
  styleUrl: './empty-state.component.scss',
})
export class EmptyStateComponent {
  private readonly emptyStateService = inject(EmptyStateService);

  @Input() title = '';
  @Input() subtitle = '';
  @Input() badge = '';
  @Input() actionLabel = '';
  @Input() compact = false;
  @Output() readonly action = new EventEmitter<void>();

  get content(): EmptyStateContent {
    return {
      title: this.title,
      subtitle: this.subtitle,
      badge: this.badge,
      actionLabel: this.actionLabel,
    };
  }

  get hasBadge(): boolean {
    return this.emptyStateService.hasContent(this.badge);
  }

  get hasSubtitle(): boolean {
    return this.emptyStateService.hasContent(this.subtitle);
  }

  get hasAction(): boolean {
    return this.emptyStateService.hasContent(this.actionLabel);
  }

  @HostBinding('class.compact')
  protected get compactHostClass(): boolean {
    return this.compact;
  }
}
