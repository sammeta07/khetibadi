import { Component, EventEmitter, HostBinding, Input, Output } from '@angular/core';

@Component({
  selector: 'app-empty-state',
  standalone: true,
  templateUrl: './empty-state.component.html',
  styleUrl: './empty-state.component.scss',
})
export class EmptyStateComponent {
  @Input() title = '';
  @Input() subtitle = '';
  @Input() badge = '';
  @Input() actionLabel = '';
  @Input() compact = false;
  @Output() readonly action = new EventEmitter<void>();

  @HostBinding('class.compact')
  protected get compactHostClass(): boolean {
    return this.compact;
  }
}
