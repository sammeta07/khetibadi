import { inject } from '@angular/core';
import { RedirectFunction, Routes } from '@angular/router';
import { AuthStateService } from './core/auth/auth-state.service';
import {
  guestGuard,
  signedInGuard,
  validFarmIdGuard,
} from './core/guards/app.guards';

const defaultFarmWorkspaceRedirect: RedirectFunction = (route) => {
  const farmId = route.paramMap.get('farmId');
  const isOwner = Boolean(
    farmId &&
    inject(AuthStateService).user()?.ownedFarms.some((farm) => farm.id === farmId),
  );
  return `/farms/${farmId}/${isOwner ? 'reports' : 'workspace/entry'}`;
};

export const appRoutes: Routes = [
  {
    path: 'login',
    canActivate: [guestGuard],
    loadComponent: () =>
      import('./features/auth/login/login.component').then((module) => module.LoginComponent),
  },
  { path: 'owner/register', redirectTo: 'farms/my-farms' },
  { path: 'owner/manage', redirectTo: 'farms/my-farms' },
  {
    path: 'farms',
    canActivate: [signedInGuard],
    canActivateChild: [signedInGuard],
    loadComponent: () =>
      import('./features/dashboard/farms-hub/dashboard.component').then((module) => module.FarmsHubComponent),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'my-farms' },
      { path: 'managed', pathMatch: 'full', redirectTo: 'my-farms' },
      {
        path: 'my-farms',
        data: { hubTab: 'owned' },
        loadComponent: () =>
          import('./features/dashboard/farms-hub-content/farms-hub-content.component').then(
            (module) => module.FarmsHubContentComponent,
          ),
      },
      {
        path: 'managed',
        data: { hubTab: 'managed' },
        loadComponent: () =>
          import('./features/dashboard/farms-hub-content/farms-hub-content.component').then(
            (module) => module.FarmsHubContentComponent,
          ),
      },
      {
        path: 'invitations',
        data: { hubTab: 'invitations' },
        loadComponent: () =>
          import('./features/dashboard/farms-hub-content/farms-hub-content.component').then(
            (module) => module.FarmsHubContentComponent,
          ),
      },
    ],
  },
  {
    path: 'farms/:farmId',
    canMatch: [validFarmIdGuard],
    canActivate: [signedInGuard],
    canActivateChild: [signedInGuard],
    loadComponent: () =>
      import('./features/dashboard/farm-workspace/farm-workspace.component').then((module) => module.FarmWorkspaceComponent),
    children: [
      { path: '', pathMatch: 'full', redirectTo: defaultFarmWorkspaceRedirect },
      {
        path: 'workspace',
        children: [
          { path: '', pathMatch: 'full', redirectTo: 'entry' },
          {
            path: 'entry',
            data: { workspaceTab: 'entry' },
            loadComponent: () =>
              import('./features/dashboard/farm-workspace-tab/farm-workspace-tab.component').then(
                (module) => module.FarmWorkspaceTabComponent,
              ),
          },
          {
            path: 'stock-in',
            data: { workspaceTab: 'stock-in' },
            loadComponent: () =>
              import('./features/dashboard/farm-workspace-tab/farm-workspace-tab.component').then(
                (module) => module.FarmWorkspaceTabComponent,
              ),
          },
          {
            path: 'chunks',
            pathMatch: 'full',
            redirectTo: '../../chunks',
          },
          {
            path: 'exports',
            data: { workspaceTab: 'exports' },
            loadComponent: () =>
              import('./features/dashboard/farm-workspace-tab/farm-workspace-tab.component').then(
                (module) => module.FarmWorkspaceTabComponent,
              ),
          },
        ],
      },
      {
        path: 'godown',
        loadComponent: () =>
          import('./features/farm-workspace/godown/godown.component').then(
            (module) => module.GodownComponent,
          ),
      },
      {
        path: 'reports',
        data: { farmSection: 'reports', workspaceTab: 'reports' },
        loadComponent: () =>
          import('./features/dashboard/farm-workspace-tab/farm-workspace-tab.component').then(
            (module) => module.FarmWorkspaceTabComponent,
          ),
      },
      {
        path: 'workers',
        data: { farmSection: 'workers', workspaceTab: 'workers' },
        loadComponent: () =>
          import('./features/dashboard/farm-workspace-tab/farm-workspace-tab.component').then(
            (module) => module.FarmWorkspaceTabComponent,
          ),
      },
      {
        path: 'chunks',
        data: { workspaceTab: 'chunks' },
        loadComponent: () =>
          import('./features/dashboard/farm-workspace-tab/farm-workspace-tab.component').then(
            (module) => module.FarmWorkspaceTabComponent,
          ),
      },
      {
        path: 'analytics',
        data: { workspaceTab: 'analytics' },
        loadComponent: () =>
          import('./features/dashboard/farm-workspace-tab/farm-workspace-tab.component').then(
            (module) => module.FarmWorkspaceTabComponent,
          ),
      },
      { path: 'entry', pathMatch: 'full', redirectTo: 'workspace/entry' },
      { path: 'exports', pathMatch: 'full', redirectTo: 'workspace/exports' },
    ],
  },
  { path: 'dashboard', pathMatch: 'full', redirectTo: 'farms/my-farms' },
  {
    path: 'entries',
    canActivate: [signedInGuard],
    loadComponent: () =>
      import('./features/daily-entry/daily-entry.component').then((module) => module.DailyEntryComponent),
  },
  {
    path: 'reports',
    canActivate: [signedInGuard],
    loadComponent: () =>
      import('./features/reports/report/report.component').then((module) => module.ReportComponent),
  },
  { path: '', pathMatch: 'full', redirectTo: 'farms/my-farms' },
  { path: '**', redirectTo: '/farms/my-farms' },
];
