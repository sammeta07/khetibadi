import { Pipe, PipeTransform } from '@angular/core';

@Pipe({
  name: 'farmRoleLabel',
  standalone: true,
})
export class FarmRoleLabelPipe implements PipeTransform {
  transform(role: 'Owner' | 'Supervisor' | 'Worker'): string {
    if (role === 'Owner') {
      return 'Farm owner';
    }
    if (role === 'Supervisor') {
      return 'Farm supervisor';
    }
    return 'Field worker';
  }
}
