import { Routes } from '@angular/router';
import { guestGuard, signedInGuard } from './core/guards/app.guards';

export const appRoutes: Routes = [
  {
    path: 'login',
    canActivate: [guestGuard],
    loadComponent: () =>
      import('./features/auth/login/login.component').then((module) => module.LoginComponent),
  },
  { path: 'owner/register', redirectTo: 'dashboard' },
  { path: 'owner/manage', redirectTo: 'dashboard' },
  {
    path: 'dashboard',
    canActivate: [signedInGuard],
    loadComponent: () =>
      import('./features/dashboard/dashboard.component').then((module) => module.DashboardComponent),
  },
  {
    path: 'farms/:farmId',
    canActivate: [signedInGuard],
    loadComponent: () =>
      import('./features/dashboard/farm-workspace.component').then((module) => module.FarmWorkspaceComponent),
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
