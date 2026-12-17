import { Injectable } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class ConfirmDialogService {
  shouldCancelOnEscape(isOpen: boolean): boolean {
    return isOpen;
  }
}
