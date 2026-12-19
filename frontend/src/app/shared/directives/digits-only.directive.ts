import { Directive, ElementRef, HostBinding, HostListener, Input, inject } from '@angular/core';

const navigationKeys = new Set([
  'Backspace',
  'Delete',
  'Tab',
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Home',
  'End',
  'Enter',
  'Escape',
  'Unidentified',
  'Process',
]);

@Directive({
  selector: '[appDigitsOnly]',
  standalone: true,
})
export class DigitsOnlyDirective {
  private readonly element = inject(ElementRef<HTMLInputElement>);

  @Input() allowDecimal = false;

  @HostBinding('attr.inputmode')
  protected get inputMode(): string {
    return this.allowDecimal ? 'decimal' : 'numeric';
  }

  @HostBinding('attr.pattern')
  protected get pattern(): string {
    return this.allowDecimal ? '[0-9]*([.][0-9]*)?' : '[0-9]*';
  }

  @HostListener('keydown', ['$event'])
  protected onKeydown(event: KeyboardEvent): void {
    if (
      event.ctrlKey ||
      event.metaKey ||
      navigationKeys.has(event.key) ||
      /^[0-9]$/.test(event.key) ||
      (this.allowDecimal && event.key === '.' && !this.element.nativeElement.value.includes('.'))
    ) {
      return;
    }
    event.preventDefault();
  }

  @HostListener('input')
  protected onInput(): void {
    this.setSanitizedValue(this.element.nativeElement.value);
  }

  @HostListener('paste', ['$event'])
  protected onPaste(event: ClipboardEvent): void {
    event.preventDefault();
    const input = this.element.nativeElement;
    const pastedText = event.clipboardData?.getData('text') ?? '';
    const sanitizedPaste = this.sanitize(pastedText);
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? input.value.length;
    const nextValue = `${input.value.slice(0, start)}${sanitizedPaste}${input.value.slice(end)}`;
    this.setSanitizedValue(nextValue);
    if (input.type !== 'number') {
      const cursor = Math.min(start + sanitizedPaste.length, input.value.length);
      input.setSelectionRange(cursor, cursor);
    }
  }

  private setSanitizedValue(value: string): void {
    const input = this.element.nativeElement;
    const sanitized = this.sanitize(value);
    if (input.value !== sanitized) {
      input.value = sanitized;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }

  private sanitize(value: string): string {
    const numeric = value.replace(/[^0-9.]/g, '');
    if (!this.allowDecimal) {
      return numeric.replace(/\./g, '');
    }
    const decimalIndex = numeric.indexOf('.');
    return decimalIndex < 0
      ? numeric
      : `${numeric.slice(0, decimalIndex)}.${numeric.slice(decimalIndex + 1).replace(/\./g, '')}`;
  }
}