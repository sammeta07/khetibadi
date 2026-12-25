import { TestBed } from '@angular/core/testing';
import type { FarmOption } from '../../shared/models/farm.models';
import { FarmContextHeaderComponent } from './farm-context-header.component';

describe('FarmContextHeaderComponent', () => {
  it('shows the active farm and role, and emits back and switch actions', async () => {
    await TestBed.configureTestingModule({
      imports: [FarmContextHeaderComponent],
    }).compileComponents();

    const fixture = TestBed.createComponent(FarmContextHeaderComponent);
    const farm: FarmOption = {
      id: '42',
      farm_name: 'Green Valley',
      location: 'North Field',
      role: 'Owner',
    };
    fixture.componentRef.setInput('farmName', farm.farm_name);
    fixture.componentRef.setInput('roleBadge', 'OWNER');
    fixture.componentRef.setInput('farmOptions', [farm]);
    fixture.componentRef.setInput('activeFarmId', farm.id);
    const backClick = vi.fn();
    const toggleSwitcher = vi.fn();
    const farmSelected = vi.fn();
    fixture.componentInstance.backClick.subscribe(backClick);
    fixture.componentInstance.toggleSwitcher.subscribe(toggleSwitcher);
    fixture.componentInstance.farmSelected.subscribe(farmSelected);
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Green Valley');
    expect(fixture.nativeElement.querySelector('.role-badge').textContent.trim()).toBe('OWNER');
    expect(fixture.nativeElement.querySelector('[aria-expanded="false"]')).not.toBeNull();
    (fixture.nativeElement.querySelector('.back-button') as HTMLButtonElement).click();
    (fixture.nativeElement.querySelector('.farm-picker-trigger') as HTMLButtonElement).click();
    fixture.componentRef.setInput('switcherOpen', true);
    fixture.detectChanges();
    (fixture.nativeElement.querySelector('.farm-option') as HTMLButtonElement).click();

    expect(backClick).toHaveBeenCalledOnce();
    expect(toggleSwitcher).toHaveBeenCalledOnce();
    expect(farmSelected).toHaveBeenCalledWith('42');

    fixture.destroy();
  });
});
