import { inject } from '@angular/core';
import { RedirectFunction, Routes } from '@angular/router';
import { AuthStateService } from './core/auth/auth-state.service';
import {
  guestGuard,
  signedInGuard,
  validFarmIdGuard,
} from './core/guards/app.guards';
import { defaultMyFarmsTab } from './shared/utils/my-farms-tab.util';

const defaultFarmWorkspaceRedirect: RedirectFunction = (route) => {
  const farmId = route.paramMap.get('farmId');
  return farmId ? `/farms/${farmId}/chunks` : '/farms/my-farms';
};
const defaultMyFarmsRedirect: RedirectFunction = () =>
  defaultMyFarmsTab(inject(AuthStateService).user());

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
      import('./features/dashboard/farms-hub/farms-hub.component').then((module) => module.FarmsHubComponent),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'my-farms' },
      {
        path: 'my-farms',
        children: [
          { path: '', pathMatch: 'full', redirectTo: defaultMyFarmsRedirect },
          {
            path: 'owned',
            data: { hubTab: 'owned' },
            loadComponent: () =>
              import('./features/dashboard/farms-hub-content/farms-hub-content.component').then(
                (module) => module.FarmsHubContentComponent,
              ),
          },
          {
            path: 'supervised',
            data: { hubTab: 'supervised' },
            loadComponent: () =>
              import('./features/dashboard/farms-hub-content/farms-hub-content.component').then(
                (module) => module.FarmsHubContentComponent,
              ),
          },
        ],
      },
      { path: 'managed', pathMatch: 'full', redirectTo: 'my-farms/supervised' },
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
  { path: 'invitations', pathMatch: 'full', redirectTo: '/farms/invitations' },
  {
    path: 'farms/:farmId',
    canMatch: [validFarmIdGuard],
    canActivate: [signedInGuard],
    canActivateChild: [signedInGuard],
    loadComponent: () =>
      import('./features/farm-workspace/shell/farm-workspace.component').then((module) => module.FarmWorkspaceComponent),
    children: [
      { path: '', pathMatch: 'full', redirectTo: defaultFarmWorkspaceRedirect },
      {
        path: 'workspace',
        children: [
          { path: '', pathMatch: 'full', redirectTo: 'entry' },
          { path: 'entry', pathMatch: 'full', redirectTo: '../../chunks' },
          { path: 'stock-in', pathMatch: 'full', redirectTo: '../../chunks/stock-in' },
          { path: 'chunks', pathMatch: 'full', redirectTo: '../../chunks' },
          { path: 'exports', pathMatch: 'full', redirectTo: '../../chunks/dispatch' },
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
          import('./features/farm-workspace/workspace-tab/farm-workspace-tab.component').then(
            (module) => module.FarmWorkspaceTabComponent,
          ),
      },
      {
        path: 'workers',
        data: { farmSection: 'workers', workspaceTab: 'workers' },
        loadComponent: () =>
          import('./features/farm-workspace/workspace-tab/farm-workspace-tab.component').then(
            (module) => module.FarmWorkspaceTabComponent,
          ),
      },
      {
        path: 'chunks',
        children: [
          {
            path: '',
            pathMatch: 'full',
            redirectTo: 'entry',
          },
          {
            path: 'entry',
            pathMatch: 'full',
            data: { workspaceTab: 'chunks' },
            loadComponent: () =>
              import('./features/farm-workspace/workspace-tab/farm-workspace-tab.component').then(
                (module) => module.FarmWorkspaceTabComponent,
              ),
          },
          {
            path: 'stock-in',
            pathMatch: 'full',
            data: { workspaceTab: 'stock-in' },
            loadComponent: () =>
              import('./features/farm-workspace/workspace-tab/farm-workspace-tab.component').then(
                (module) => module.FarmWorkspaceTabComponent,
              ),
          },
          {
            path: 'dispatch',
            pathMatch: 'full',
            data: { workspaceTab: 'exports' },
            loadComponent: () =>
              import('./features/farm-workspace/workspace-tab/farm-workspace-tab.component').then(
                (module) => module.FarmWorkspaceTabComponent,
              ),
          },
        ],
      },
      {
        path: 'analytics',
        pathMatch: 'full',
        redirectTo: 'insights',
      },
      {
        path: 'insights',
        data: { workspaceTab: 'analytics' },
        loadComponent: () =>
          import('./features/farm-workspace/workspace-tab/farm-workspace-tab.component').then(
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
