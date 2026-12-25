import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AuthStateService } from '../../core/auth/auth-state.service';
import { NotificationService } from '../../core/notifications/notification.service';
import type { BottomNavItem } from '../bottom-nav/farm-bottom-nav.component';

export type FarmRoleBadge = 'OWNER' | 'SUPERVISOR' | 'WORKER';

@Injectable({ providedIn: 'root' })
export class FarmShellStateService {
  private readonly authState = inject(AuthStateService);
  private readonly notifications = inject(NotificationService);
  private readonly router = inject(Router);

  readonly activeFarmId = signal<string | null>(this.authState.activeFarmId() || null);
  readonly activeFarm = computed(() =>
    this.authState.farms().find((farm) => farm.id === this.activeFarmId()) ?? null,
  );
  readonly activeFarmName = computed(() => this.activeFarm()?.farm_name ?? 'Select Farm');
  readonly activeRole = computed<FarmRoleBadge | null>(() => {
    const role = this.activeFarm()?.role;
    if (role === 'Owner') {
      return 'OWNER';
    }
    if (role === 'Supervisor') {
      return 'SUPERVISOR';
    }
    if (role === 'Worker') {
      return 'WORKER';
    }
    return null;
  });
  readonly farmOptions = computed(() => this.authState.farms());
  readonly switcherOpen = signal(false);
  readonly loggingOut = signal(false);
  readonly accountDetailsOpen = signal(false);
  readonly navItems = computed<readonly BottomNavItem[]>(() => {
    const farmId = this.activeFarmId();
    if (!farmId || !this.activeFarm()) {
      return [];
    }
    return [
      { label: 'Store', path: ['/farms', farmId, 'store'], icon: 'store' },
      { label: 'Workers', path: ['/farms', farmId, 'workers'], icon: 'workers' },
      { label: 'Workspace', path: ['/farms', farmId, 'workspace'], icon: 'workspace' },
      { label: 'Insights', path: ['/farms', farmId, 'insights'], icon: 'insights' },
      { label: 'Reports', path: ['/farms', farmId, 'reports'], icon: 'reports' },
    ];
  });

  setFarmContext(farmId: string): void {
    this.activeFarmId.set(farmId);
    this.authState.setActiveFarmId(farmId);
    this.closeSwitcher();
  }

  toggleSwitcher(): void {
    this.switcherOpen.update((open) => !open);
  }

  closeSwitcher(): void {
    this.switcherOpen.set(false);
  }

  selectFarm(farmId: string): void {
    this.closeSwitcher();
    if (!this.authState.farms().some((farm) => farm.id === farmId) || farmId === this.activeFarmId()) {
      return;
    }

    const segments = this.router.url.split(/[?#]/, 1)[0].split('/').filter(Boolean);
    const currentSection = segments[2] ?? '';
    const legacySection = segments[3] ?? '';
    let destination: string[];
    if (currentSection === 'store') {
      destination = ['store', ['buyers', 'suppliers', 'godown', 'bills'].includes(legacySection)
        ? legacySection
        : 'godown'];
    } else if (currentSection === 'workers') {
      destination = ['workers', ['attendance', 'register', 'ledger', 'workers'].includes(legacySection)
        ? legacySection
        : 'attendance'];
    } else if (currentSection === 'workspace' || currentSection === 'chunks') {
      const workspaceTab =
        legacySection === 'stock-in' || legacySection === 'stock' ? 'stock' :
          legacySection === 'exports' || legacySection === 'dispatch' ? 'dispatch' :
            'entry';
      destination = ['workspace', workspaceTab];
    } else if (currentSection === 'godown') {
      destination = ['store', 'godown'];
    } else if (['reports', 'insights', 'analytics'].includes(currentSection)) {
      destination = [currentSection === 'analytics' ? 'insights' : currentSection];
    } else {
      destination = ['workspace', 'entry'];
    }
    void this.router.navigate(['/farms', farmId, ...destination]);
  }

  openSettings(): void {
    this.accountDetailsOpen.set(true);
  }

  closeSettings(): void {
    this.accountDetailsOpen.set(false);
  }

  async signOut(): Promise<void> {
    if (this.loggingOut()) {
      return;
    }

    this.loggingOut.set(true);
    try {
      this.closeSwitcher();
      this.closeSettings();
      this.notifications.dismissAll();
      this.authState.clear();
      await this.router.navigate(['/login']);
    } catch (error) {
      this.notifications.error('Could not complete sign out. Please try again.');
      throw error;
    } finally {
      this.loggingOut.set(false);
    }
  }
}
