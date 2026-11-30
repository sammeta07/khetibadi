import { Pipe, PipeTransform } from '@angular/core';
import { TitleCasePipe } from '@angular/common';

export type SmartTitleCaseMode = 'title' | 'uppercase' | 'sentence';

@Pipe({
  name: 'smartTitleCase',
  standalone: true,
})
export class SmartTitleCasePipe implements PipeTransform {
  private readonly titleCasePipe = new TitleCasePipe();

  transform(value: string | null | undefined, mode: SmartTitleCaseMode = 'title'): string {
    const text = value?.trim().replace(/\s+/g, ' ') ?? '';
    if (!text) {
      return '';
    }
    if (mode === 'uppercase') {
      return text.toUpperCase();
    }
    if (mode === 'sentence') {
      const sentence = text.toLowerCase();
      return `${sentence[0].toUpperCase()}${sentence.slice(1)}`;
    }
    return this.titleCasePipe.transform(text);
  }
}
