import { Injectable } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class EmptyStateService {
  hasContent(value: string): boolean {
    return Boolean(value);
  }
}
