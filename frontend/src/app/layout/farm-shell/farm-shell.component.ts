import { Component, DestroyRef, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterOutlet } from '@angular/router';
import { AppTopBarComponent } from '../top-bar/app-top-bar.component';
import { FarmBottomNavComponent } from '../bottom-nav/farm-bottom-nav.component';
import { FarmContextHeaderComponent } from '../farm-context-header/farm-context-header.component';
import { FarmShellStateService } from './farm-shell.state';

@Component({
  selector: 'app-farm-shell',
  standalone: true,
  imports: [
    RouterOutlet,
    AppTopBarComponent,
    FarmContextHeaderComponent,
    FarmBottomNavComponent,
  ],
  templateUrl: './farm-shell.component.html',
  styleUrl: './farm-shell.component.scss',
})
export class FarmShellComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly shellState = inject(FarmShellStateService);

  ngOnInit(): void {
    this.route.paramMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((params) => {
        const farmId = params.get('farmId');
        if (farmId) {
          this.shellState.setFarmContext(farmId);
        }
      });
  }

  protected onBackToFarms(): void {
    this.shellState.closeSwitcher();
    void this.router.navigate(['/farms', 'my-farms']);
  }

  protected onFarmSelected(farmId: string): void {
    this.shellState.selectFarm(farmId);
  }

  protected onLogout(): void {
    void this.shellState.signOut().catch((error: unknown) => {
      console.error('Could not sign out.', error);
    });
  }
}
