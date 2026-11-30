import {
  AfterViewInit,
  booleanAttribute,
  Directive,
  ElementRef,
  HostListener,
  Input,
  OnDestroy,
  inject,
} from '@angular/core';

@Directive({
  selector: '[appNormalizeText]',
  standalone: true,
})
export class NormalizeTextDirective implements AfterViewInit, OnDestroy {
  private readonly element = inject(ElementRef<HTMLInputElement | HTMLTextAreaElement>);
  private form: HTMLFormElement | null = null;
  private readonly normalizeOnSubmit = (): void => this.normalize();

  @Input({ transform: booleanAttribute }) appNormalizeText = true;

  ngAfterViewInit(): void {
    this.form = this.element.nativeElement.closest('form');
    this.form?.addEventListener('submit', this.normalizeOnSubmit, true);
  }

  ngOnDestroy(): void {
    this.form?.removeEventListener('submit', this.normalizeOnSubmit, true);
  }

  @HostListener('blur')
  protected onBlur(): void {
    this.normalize();
  }

  private normalize(): void {
    const input = this.element.nativeElement;
    const trimmed = input.value.trim().replace(/\s+/g, ' ');
    const normalized = this.appNormalizeText ? trimmed.toLowerCase() : trimmed;
    if (input.value !== normalized) {
      input.value = normalized;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }
}
