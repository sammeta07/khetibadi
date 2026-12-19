import { Injectable } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class EmptyStateService {
  hasContent(value: string | null | undefined): boolean {
    return Boolean(value?.trim());
  }
}