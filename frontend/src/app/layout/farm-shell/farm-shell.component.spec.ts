import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, RouterOutlet } from '@angular/router';
import { AuthStateService } from '../../core/auth/auth-state.service';
import type { AppUser } from '../../shared/models/user.models';
import { FarmShellComponent } from './farm-shell.component';
import { FarmShellStateService } from './farm-shell.state';

@Component({
  standalone: true,
  template: '',
})
class FarmRoutePageComponent {}

@Component({
  standalone: true,
  imports: [RouterOutlet],
  template: '<router-outlet />',
})
class FarmWorkspaceRouteProviderComponent {}

@Component({
  standalone: true,
  imports: [RouterOutlet],
  template: '<router-outlet />',
})
class FarmShellTestHostComponent {}

describe('FarmShellComponent', () => {
  beforeEach(async () => {
    localStorage.clear();
    sessionStorage.clear();
    await TestBed.configureTestingModule({
      imports: [FarmShellTestHostComponent],
      providers: [
        provideRouter([
          {
            path: 'farms/:farmId',
            component: FarmShellComponent,
            children: [
              {
                path: '',
                component: FarmWorkspaceRouteProviderComponent,
                children: [
                  { path: 'reports', component: FarmRoutePageComponent },
                  {
                    path: 'workers',
                    component: FarmWorkspaceRouteProviderComponent,
                    children: [
                      { path: 'attendance', component: FarmRoutePageComponent },
                    ],
                  },
                ],
              },
            ],
          },
          { path: 'login', component: FarmRoutePageComponent },
        ]),
      ],
    }).compileComponents();
  });

  it('keeps chrome mounted and updates active navigation when child routes change', async () => {
    const authState = TestBed.inject(AuthStateService);
    authState.setUser(owner);
    const fixture = TestBed.createComponent(FarmShellTestHostComponent);
    const router = TestBed.inject(Router);

    await router.navigateByUrl('/farms/42/reports');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const topBar = fixture.nativeElement.querySelector('app-top-bar');
    const shell = fixture.nativeElement.querySelector('app-farm-shell');
    expect(shell.querySelector('.role-badge').textContent.trim()).toBe('OWNER');
    expect(shell.querySelector('.nav-item.is-active').textContent.trim()).toBe('Reports');

    (shell.querySelector('[aria-label="Settings"]') as HTMLButtonElement).click();
    expect(TestBed.inject(FarmShellStateService).accountDetailsOpen()).toBe(true);
    TestBed.inject(FarmShellStateService).closeSettings();

    await router.navigateByUrl('/farms/42/workers/attendance');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('app-farm-shell')).toBe(shell);
    expect(fixture.nativeElement.querySelector('app-top-bar')).toBe(topBar);
    expect(shell.querySelector('.nav-item.is-active').textContent.trim()).toBe('Workers');

    fixture.destroy();
  });

  it('guards against concurrent sign-out actions while navigation is pending', async () => {
    const authState = TestBed.inject(AuthStateService);
    authState.setUser(owner);
    const shellState = TestBed.inject(FarmShellStateService);
    const router = TestBed.inject(Router);
    let finishNavigation!: (navigated: boolean) => void;
    const navigate = vi.spyOn(router, 'navigate').mockImplementation(() =>
      new Promise<boolean>((resolve) => {
        finishNavigation = resolve;
      }),
    );
    const clear = vi.spyOn(authState, 'clear');

    const firstSignOut = shellState.signOut();
    expect(shellState.loggingOut()).toBe(true);
    await shellState.signOut();

    expect(clear).toHaveBeenCalledOnce();
    expect(navigate).toHaveBeenCalledOnce();
    finishNavigation(true);
    await firstSignOut;
    expect(shellState.loggingOut()).toBe(false);
  });
});

const owner: AppUser = {
  id: 'user-1',
  name: 'Owner',
  mobile: null,
  email: 'owner@example.com',
  ownedFarms: [{
    id: '42',
    owner_id: 'user-1',
    farm_name: 'Green Valley',
    location: null,
  }],
  managedFarms: [],
  workerFarms: [],
  farmMemberships: [],
};
