import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthStateService } from '../../core/auth/auth-state.service';
import { NotificationService } from '../../core/notifications/notification.service';
import { FarmWorkspaceService } from './farm-workspace.service';
import { FarmWorkspaceComponent } from './farm-workspace.component';

describe('FarmWorkspaceComponent farm switching', () => {
  async function createComponent(
    url: string,
    segments: string[],
    ownedFarmIds: string[],
  ) {
    const parsedUrl = {
      root: {
        children: {
          primary: { segments: segments.map((path) => ({ path })) },
        },
      },
      queryParams: { month: '2026-12' },
      fragment: 'details',
    };
    const router = {
      url,
      parseUrl: vi.fn().mockReturnValue(parsedUrl),
      createUrlTree: vi.fn(),
    };
    await TestBed.configureTestingModule({
      imports: [FarmWorkspaceComponent],
      providers: [
        { provide: ActivatedRoute, useValue: {} },
        { provide: Router, useValue: router },
        {
          provide: AuthStateService,
          useValue: { user: () => ({ ownedFarms: ownedFarmIds.map((id) => ({ id })) }) },
        },
        { provide: NotificationService, useValue: {} },
        { provide: FarmWorkspaceService, useValue: {} },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(FarmWorkspaceComponent);
    return { component: fixture.componentInstance, router };
  }

  it('preserves the section, sub-path, query params, and fragment for a compatible role', async () => {
    const { component, router } = await createComponent(
      '/farms/1/exports/history?month=2026-12#details',
      ['farms', '1', 'exports', 'history'],
      ['1', '2'],
    );

    component.switchFarmRoute('2');

    expect(router.createUrlTree).toHaveBeenCalledWith(
      ['/farms', '2', 'exports', 'history'],
      { queryParams: { month: '2026-12' }, fragment: 'details' },
    );
  });

  it('uses the owner default tab when the current section is unavailable on the target farm', async () => {
    const { component, router } = await createComponent(
      '/farms/1/chunks?month=2026-12#details',
      ['farms', '1', 'chunks'],
      ['2'],
    );

    component.switchFarmRoute('2');

    expect(router.createUrlTree).toHaveBeenCalledWith(
      ['/farms', '2', 'reports'],
      { queryParams: { month: '2026-12' }, fragment: 'details' },
    );
  });

  it('uses the supervisor default tab when no current section is available', async () => {
    const { component, router } = await createComponent(
      '/farms/1',
      ['farms', '1'],
      [],
    );

    component.switchFarmRoute('2');

    expect(router.createUrlTree).toHaveBeenCalledWith(
      ['/farms', '2', 'entry'],
      { queryParams: { month: '2026-12' }, fragment: 'details' },
    );
  });
});
