import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  convertToParamMap,
  provideRouter,
  Router,
  RouterOutlet,
  type Routes,
} from '@angular/router';
import type { PartialMatchRouteSnapshot, RedirectFunction } from '@angular/router';
import { appRoutes } from './app.routes';

@Component({
  standalone: true,
  imports: [RouterOutlet],
  template: '<router-outlet />',
})
class RouteOutletComponent {}

@Component({
  standalone: true,
  template: '',
})
class RoutePageComponent {}

describe('farm subtab routes', () => {
  function farmWorkspaceRoutes() {
    const farmRoute = appRoutes.find((route) => route.path === 'farms/:farmId');
    const workspaceProvider = farmRoute?.children?.find((route) => route.path === '');
    return workspaceProvider?.children ?? [];
  }

  it('provides dedicated child routes for Store, Workers, and Workspace', () => {
    const routes = farmWorkspaceRoutes();
    const store = routes.find((route) => route.path === 'store');
    const workers = routes.find((route) => route.path === 'workers');
    const workspace = routes.find((route) => route.path === 'workspace');

    expect(store?.children?.map((route) => route.path)).toEqual([
      '',
      'buyers',
      'suppliers',
      'godown',
      'bills',
    ]);
    expect(workers?.children?.map((route) => route.path)).toEqual([
      '',
      'attendance',
      'register',
      'ledger',
      'workers',
    ]);
    expect(workspace?.children?.map((route) => route.path)).toEqual([
      '',
      'entry',
      'stock',
      'dispatch',
      'stock-in',
      'chunks',
      'exports',
    ]);
  });

  it('keeps the legacy Godown URL redirected into the Store Godown route', () => {
    const legacyGodown = farmWorkspaceRoutes().find((route) => route.path === 'godown');

    expect(legacyGodown?.pathMatch).toBe('full');
    expect(typeof legacyGodown?.redirectTo).toBe('function');
    const redirect = legacyGodown?.redirectTo as RedirectFunction;
    const route = {
      paramMap: convertToParamMap({ farmId: '42' }),
    } as PartialMatchRouteSnapshot;

    expect(redirect(route)).toBe('/farms/42/store/godown');
  });

  it('redirects the old Godown URL while preserving its farm ID', async () => {
    const redirect = farmWorkspaceRoutes().find((route) => route.path === 'godown')
      ?.redirectTo as RedirectFunction;
    const routes: Routes = [{
      path: 'farms/:farmId',
      component: RouteOutletComponent,
      children: [{
        path: '',
        component: RouteOutletComponent,
        children: [
          { path: 'godown', pathMatch: 'full', redirectTo: redirect },
          {
            path: 'store',
            component: RouteOutletComponent,
            children: [{ path: 'godown', component: RoutePageComponent }],
          },
        ],
      }],
    }];

    await TestBed.configureTestingModule({
      imports: [RouteOutletComponent],
      providers: [provideRouter(routes)],
    }).compileComponents();

    const fixture = TestBed.createComponent(RouteOutletComponent);
    fixture.detectChanges();
    await TestBed.inject(Router).navigateByUrl('/farms/42/godown');

    expect(TestBed.inject(Router).url).toBe('/farms/42/store/godown');

    fixture.destroy();
  });

  it('provides separate routes for Farms Hub lists and invitation filters', () => {
    const farmsRoute = appRoutes.find((route) => route.path === 'farms');
    const ownedSupervisedRoutes = farmsRoute?.children
      ?.find((route) => route.path === 'my-farms')
      ?.children?.filter((route) => route.path === 'owned' || route.path === 'supervised');
    const invitationsRoute = farmsRoute?.children?.find((route) => route.path === 'invitations');

    expect(ownedSupervisedRoutes?.map((route) => route.path)).toEqual(['owned', 'supervised']);
    expect(ownedSupervisedRoutes?.every((route) => typeof route.loadComponent === 'function')).toBe(true);
    expect(invitationsRoute?.children?.map((route) => route.path)).toEqual([
      '',
      'received',
      'sent',
    ]);
    expect(invitationsRoute?.children?.slice(1).every(
      (route) => typeof route.loadComponent === 'function',
    )).toBe(true);
  });
});
