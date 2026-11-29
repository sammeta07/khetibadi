import { Routes } from '@angular/router';
import { guestGuard, managedFarmGuard, ownerGuard, signedInGuard } from './core/guards/app.guards';

export const appRoutes: Routes = [
  {
    path: 'login',
    canActivate: [guestGuard],
    loadComponent: () =>
      import('./features/auth/login/login.component').then((module) => module.LoginComponent),
  },
  {
    path: 'owner/register',
    loadComponent: () =>
      import('./features/farm-setup/farm-setup.component').then((module) => module.FarmSetupComponent),
    data: { mode: 'register' },
  },
  {
    path: 'owner/manage',
    canActivate: [signedInGuard, ownerGuard, managedFarmGuard],
    loadComponent: () =>
      import('./features/farm-setup/farm-setup.component').then((module) => module.FarmSetupComponent),
    data: { mode: 'manage' },
  },
  {
    path: 'dashboard',
    canActivate: [signedInGuard, ownerGuard],
    loadComponent: () =>
      import('./features/dashboard/dashboard.component').then((module) => module.DashboardComponent),
  },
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
      import('./features/reports/report.component').then((module) => module.ReportComponent),
  },
  { path: '', pathMatch: 'full', redirectTo: 'login' },
  { path: '**', redirectTo: 'login' },
];
