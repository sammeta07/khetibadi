import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthStateService } from '../../core/auth/auth-state.service';
import { FarmSetupComponent } from './farm-setup.component';
import { FarmSetupService } from './farm-setup.service';

describe('FarmSetupComponent', () => {
  it('marks invalid farm details as touched without submitting', async () => {
    const createFarm = vi.fn();
    await TestBed.configureTestingModule({
      imports: [FarmSetupComponent],
      providers: [
        { provide: FarmSetupService, useValue: { createFarm } },
        { provide: AuthStateService, useValue: {} },
        { provide: ActivatedRoute, useValue: { snapshot: { data: {} } } },
        { provide: Router, useValue: {} },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(FarmSetupComponent);
    const component = fixture.componentInstance;

    await component['registerFarm']();

    expect(createFarm).not.toHaveBeenCalled();
    expect(component['farmForm'].touched).toBe(true);
  });
});
