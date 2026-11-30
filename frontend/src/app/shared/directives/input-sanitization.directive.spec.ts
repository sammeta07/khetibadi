import { Component } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { TestBed } from '@angular/core/testing';
import { DigitsOnlyDirective } from './digits-only.directive';
import { NormalizeTextDirective } from './normalize-text.directive';

@Component({
  standalone: true,
  imports: [ReactiveFormsModule, DigitsOnlyDirective, NormalizeTextDirective],
  template: `
    <form [formGroup]="form">
      <input formControlName="digits" appDigitsOnly />
      <input formControlName="decimal" appDigitsOnly [allowDecimal]="true" />
      <input formControlName="name" appNormalizeText />
      <textarea formControlName="notes" [appNormalizeText]="false"></textarea>
    </form>
  `,
})
class SanitizationTestHost {
  readonly form = new FormGroup({
    digits: new FormControl('', { nonNullable: true }),
    decimal: new FormControl('', { nonNullable: true }),
    name: new FormControl('', { nonNullable: true }),
    notes: new FormControl('', { nonNullable: true }),
  });
}

describe('input sanitization directives', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [SanitizationTestHost],
    }).compileComponents();
  });

  it('filters invalid pasted characters and permits decimals only when enabled', () => {
    const fixture = TestBed.createComponent(SanitizationTestHost);
    fixture.detectChanges();
    const inputs = fixture.nativeElement.querySelectorAll('input');
    const invalidKey = new KeyboardEvent('keydown', { key: 'e', cancelable: true, bubbles: true });
    inputs[0].dispatchEvent(invalidKey);
    expect(invalidKey.defaultPrevented).toBe(true);

    const paste = (input: HTMLInputElement, text: string) => {
      const event = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'clipboardData', {
        value: { getData: () => text },
      });
      input.dispatchEvent(event);
    };

    paste(inputs[0], '1+2.3e');
    paste(inputs[1], '1+2.3.4e');
    fixture.detectChanges();

    expect(fixture.componentInstance.form.controls.digits.value).toBe('123');
    expect(fixture.componentInstance.form.controls.decimal.value).toBe('12.34');
    expect(inputs[0].getAttribute('inputmode')).toBe('numeric');
    expect(inputs[0].getAttribute('pattern')).toBe('[0-9]*');
  });

  it('normalizes text on blur and preserves sentence casing for notes', () => {
    const fixture = TestBed.createComponent(SanitizationTestHost);
    fixture.detectChanges();
    const inputs = fixture.nativeElement.querySelectorAll('input');
    const notes = fixture.nativeElement.querySelector('textarea');

    inputs[2].value = '  Hari     Prasad  ';
    inputs[2].dispatchEvent(new Event('input', { bubbles: true }));
    inputs[2].dispatchEvent(new Event('blur'));
    notes.value = '  Bagging,     Cleaning  ';
    notes.dispatchEvent(new Event('input', { bubbles: true }));
    notes.dispatchEvent(new Event('blur'));
    fixture.detectChanges();

    expect(fixture.componentInstance.form.controls.name.value).toBe('hari prasad');
    expect(fixture.componentInstance.form.controls.notes.value).toBe('Bagging, Cleaning');

    inputs[2].value = '  VIPIN     SINGH ';
    inputs[2].dispatchEvent(new Event('input', { bubbles: true }));
    fixture.nativeElement.querySelector('form').dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true }),
    );
    expect(fixture.componentInstance.form.controls.name.value).toBe('vipin singh');
  });
});
