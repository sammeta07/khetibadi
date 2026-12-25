import { inject } from '@angular/core';
import { RedirectFunction, Routes } from '@angular/router';
import { AuthStateService } from './core/auth/auth-state.service';
import {
  guestGuard,
  signedInGuard,
  validFarmIdGuard,
} from './core/guards/app.guards';
import { defaultMyFarmsTab } from './shared/utils/my-farms-tab.util';
import { FarmShellComponent } from './layout/farm-shell/farm-shell.component';

const defaultFarmWorkspaceRedirect: RedirectFunction = (route) => {
  const farmId = route.paramMap.get('farmId');
  return farmId ? `/farms/${farmId}/workspace/entry` : '/farms/my-farms';
};
const legacyFarmPathRedirect = (destination: string): RedirectFunction => (route) => {
  const farmId = route.paramMap.get('farmId');
  return farmId ? `/farms/${farmId}/${destination}` : '/farms/my-farms';
};
const defaultMyFarmsRedirect: RedirectFunction = () =>
  defaultMyFarmsTab(inject(AuthStateService).user());
const farmWorkspaceChildren: Routes = [
  { path: '', pathMatch: 'full', redirectTo: defaultFarmWorkspaceRedirect },
  {
    path: 'store',
    loadComponent: () =>
      import('./features/farm-workspace/store/store-shell.component').then(
        (module) => module.StoreShellComponent,
      ),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'buyers' },
      {
        path: 'buyers',
        loadComponent: () =>
          import('./features/farm-workspace/store/store-subtab-pages.component').then(
            (module) => module.StoreBuyersComponent,
          ),
      },
      {
        path: 'suppliers',
        loadComponent: () =>
          import('./features/farm-workspace/store/store-subtab-pages.component').then(
            (module) => module.StoreSuppliersComponent,
          ),
      },
      {
        path: 'godown',
        loadComponent: () =>
          import('./features/farm-workspace/store/store-subtab-pages.component').then(
            (module) => module.StoreGodownComponent,
          ),
      },
      {
        path: 'bills',
        loadComponent: () =>
          import('./features/farm-workspace/store/store-subtab-pages.component').then(
            (module) => module.StoreBillsComponent,
          ),
      },
    ],
  },
  {
    path: 'workers',
    loadComponent: () =>
      import('./features/farm-workspace/workers/workers-shell.component').then(
        (module) => module.WorkersShellComponent,
      ),
    children: [
      {
        path: '',
        pathMatch: 'full',
        redirectTo: 'attendance',
      },
      {
        path: 'attendance',
        loadComponent: () =>
          import('./features/farm-workspace/workers/workers-subtab-pages.component').then(
            (module) => module.WorkersAttendanceComponent,
          ),
      },
      {
        path: 'register',
        loadComponent: () =>
          import('./features/farm-workspace/workers/workers-subtab-pages.component').then(
            (module) => module.WorkersRegisterComponent,
          ),
      },
      {
        path: 'ledger',
        loadComponent: () =>
          import('./features/farm-workspace/workers/workers-subtab-pages.component').then(
            (module) => module.WorkersLedgerComponent,
          ),
      },
      {
        path: 'workers',
        loadComponent: () =>
          import('./features/farm-workspace/workers/workers-subtab-pages.component').then(
            (module) => module.WorkersDirectoryComponent,
          ),
      },
    ],
  },
  {
    path: 'workspace',
    loadComponent: () =>
      import('./features/farm-workspace/workspace/workspace-shell.component').then(
        (module) => module.WorkspaceShellComponent,
      ),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'entry' },
      {
        path: 'entry',
        data: { workspaceTab: 'chunks' },
        loadComponent: () =>
          import('./features/farm-workspace/workspace/workspace-subtab-pages.component').then(
            (module) => module.WorkspaceEntryComponent,
          ),
      },
      {
        path: 'stock',
        data: { workspaceTab: 'stock-in' },
        loadComponent: () =>
          import('./features/farm-workspace/workspace/workspace-subtab-pages.component').then(
            (module) => module.WorkspaceStockComponent,
          ),
      },
      {
        path: 'dispatch',
        data: { workspaceTab: 'exports' },
        loadComponent: () =>
          import('./features/farm-workspace/workspace/workspace-subtab-pages.component').then(
            (module) => module.WorkspaceDispatchComponent,
          ),
      },
      { path: 'stock-in', pathMatch: 'full', redirectTo: 'stock' },
      { path: 'chunks', pathMatch: 'full', redirectTo: 'entry' },
      { path: 'exports', pathMatch: 'full', redirectTo: 'dispatch' },
    ],
  },
  {
    path: 'godown',
    pathMatch: 'full',
    redirectTo: legacyFarmPathRedirect('store/godown'),
  },
  {
    path: 'chunks',
    children: [
      { path: '', pathMatch: 'full', redirectTo: legacyFarmPathRedirect('workspace/entry') },
      { path: 'entry', pathMatch: 'full', redirectTo: legacyFarmPathRedirect('workspace/entry') },
      { path: 'stock-in', pathMatch: 'full', redirectTo: legacyFarmPathRedirect('workspace/stock') },
      { path: 'dispatch', pathMatch: 'full', redirectTo: legacyFarmPathRedirect('workspace/dispatch') },
    ],
  },
  {
    path: 'reports',
    loadComponent: () =>
      import('./features/reports/report/report.component').then(
        (module) => module.ReportComponent,
      ),
  },
  {
    path: 'analytics',
    pathMatch: 'full',
    redirectTo: 'insights',
  },
  {
    path: 'insights',
    loadComponent: () =>
      import('./features/farm-workspace/workspace/farm-analytics-route.component').then(
        (module) => module.FarmAnalyticsRouteComponent,
      ),
  },
  { path: 'entry', pathMatch: 'full', redirectTo: 'workspace/entry' },
  { path: 'exports', pathMatch: 'full', redirectTo: 'workspace/dispatch' },
];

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
              import('./features/dashboard/farms-hub-content/farms-hub-tab-pages.component').then(
                (module) => module.OwnedFarmsComponent,
              ),
          },
          {
            path: 'supervised',
            data: { hubTab: 'supervised' },
            loadComponent: () =>
              import('./features/dashboard/farms-hub-content/farms-hub-tab-pages.component').then(
                (module) => module.SupervisedFarmsComponent,
              ),
          },
        ],
      },
      { path: 'managed', pathMatch: 'full', redirectTo: 'my-farms/supervised' },
      {
        path: 'invitations',
        loadComponent: () =>
          import('./features/dashboard/farms-hub/invitations-shell.component').then(
            (module) => module.InvitationsShellComponent,
          ),
        children: [
          { path: '', pathMatch: 'full', redirectTo: 'received' },
          {
            path: 'received',
            data: { hubTab: 'invitations', invitationSubTab: 'received' },
            loadComponent: () =>
              import('./features/dashboard/farms-hub-content/farms-hub-tab-pages.component').then(
                (module) => module.ReceivedInvitationsComponent,
              ),
          },
          {
            path: 'sent',
            data: { hubTab: 'invitations', invitationSubTab: 'sent' },
            loadComponent: () =>
              import('./features/dashboard/farms-hub-content/farms-hub-tab-pages.component').then(
                (module) => module.SentInvitationsComponent,
              ),
          },
        ],
      },
    ],
  },
  { path: 'invitations', pathMatch: 'full', redirectTo: '/farms/invitations' },
  {
    path: 'farms/:farmId',
    canMatch: [validFarmIdGuard],
    canActivate: [signedInGuard],
    canActivateChild: [signedInGuard],
    component: FarmShellComponent,
    children: [
      {
        path: '',
        loadComponent: () =>
          import('./features/farm-workspace/shell/farm-workspace.component').then(
            (module) => module.FarmWorkspaceComponent,
          ),
        children: farmWorkspaceChildren,
      },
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
