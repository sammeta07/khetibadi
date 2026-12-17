import { TestBed } from '@angular/core/testing';
import { NotificationService } from '../../../core/notifications/notification.service';
import { FarmsDataService } from '../../farms/data-access/farms-data.service';
import { AddFarmModalComponent } from './add-farm-modal.component';

describe('AddFarmModalComponent', () => {
  it('requires all fields, shows inline errors, and trims values before creating a farm', async () => {
    const createFarm = vi.fn().mockResolvedValue({});
    const dashboard = { createFarm, updateFarm: vi.fn() };
    const notifications = { success: vi.fn(), error: vi.fn() };

    await TestBed.configureTestingModule({
      imports: [AddFarmModalComponent],
      providers: [
        { provide: FarmsDataService, useValue: dashboard },
        { provide: NotificationService, useValue: notifications },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(AddFarmModalComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();
    const inputs = fixture.nativeElement.querySelectorAll('.modal-form input') as NodeListOf<HTMLInputElement>;
    const submit = fixture.nativeElement.querySelector('button[type="submit"]') as HTMLButtonElement;

    expect(Array.from(inputs).every((input) => input.required)).toBe(true);
    expect(fixture.nativeElement.textContent).toContain('Farm name *');
    expect(fixture.nativeElement.textContent).toContain('Location *');
    expect(fixture.nativeElement.textContent).toContain('Total area (acres) *');
    expect(submit.disabled).toBe(true);

    component['form'].setValue({
      farmName: '   ',
      location: '   ',
      totalArea: 0,
    });
    fixture.detectChanges();
    await component['submit']();
    fixture.detectChanges();

    expect(submit.disabled).toBe(true);
    expect(fixture.nativeElement.textContent).toContain('Farm name is required.');
    expect(fixture.nativeElement.textContent).toContain('Location is required.');
    expect(fixture.nativeElement.textContent).toContain('Enter a valid area greater than 0.');
    expect(createFarm).not.toHaveBeenCalled();

    component['form'].setValue({
      farmName: '  Green Farm  ',
      location: '  North District  ',
      totalArea: 3.75,
    });
    fixture.detectChanges();
    expect(submit.disabled).toBe(false);
    await component['submit']();

    expect(createFarm).toHaveBeenCalledWith({
      farmName: 'Green Farm',
      location: 'North District',
      totalArea: 3.75,
    });
    expect(notifications.success).toHaveBeenCalledOnce();
  });
});
