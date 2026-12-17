import { Component, EventEmitter, HostListener, inject, Input, Output } from '@angular/core';
import type { ConfirmDialogContent } from './confirm-dialog.models';
import { ConfirmDialogService } from './confirm-dialog.service';

@Component({
  selector: 'app-confirm-dialog',
  standalone: true,
  templateUrl: './confirm-dialog.component.html',
  styleUrl: './confirm-dialog.component.scss',
})
export class ConfirmDialogComponent {
  private readonly confirmDialogService = inject(ConfirmDialogService);

  @Input() open = false;
  @Input() title = 'Confirm action';
  @Input() message = 'Are you sure you want to continue?';
  @Input() confirmLabel = 'Confirm';
  @Input() cancelLabel = 'Cancel';
  @Output() readonly confirmed = new EventEmitter<void>();
  @Output() readonly cancelled = new EventEmitter<void>();

  get content(): ConfirmDialogContent {
    return {
      title: this.title,
      message: this.message,
      confirmLabel: this.confirmLabel,
      cancelLabel: this.cancelLabel,
    };
  }

  protected confirm(): void {
    this.confirmed.emit();
  }

  protected cancel(): void {
    this.cancelled.emit();
  }

  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    if (this.confirmDialogService.shouldCancelOnEscape(this.open)) {
      this.cancel();
    }
  }
}
