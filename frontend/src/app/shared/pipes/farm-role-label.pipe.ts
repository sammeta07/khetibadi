import { Pipe, PipeTransform } from '@angular/core';

@Pipe({
  name: 'farmRoleLabel',
  standalone: true,
})
export class FarmRoleLabelPipe implements PipeTransform {
  transform(role: 'Owner' | 'Leader' | 'Worker'): string {
    if (role === 'Owner') {
      return 'Farm owner';
    }
    if (role === 'Leader') {
      return 'Farm leader';
    }
    return 'Field worker';
  }
}
