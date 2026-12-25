import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { FarmBottomNavComponent } from './farm-bottom-nav.component';

@Component({
  standalone: true,
  template: '',
})
class FarmRoutePageComponent {}

describe('FarmBottomNavComponent', () => {
  it('renders five routes and highlights the active route and its child routes', async () => {
    await TestBed.configureTestingModule({
      imports: [FarmBottomNavComponent],
      providers: [
        provideRouter([
          { path: 'farms/:farmId/:section', component: FarmRoutePageComponent },
          { path: 'farms/:farmId/:section/:subsection', component: FarmRoutePageComponent },
        ]),
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(FarmBottomNavComponent);
    fixture.componentRef.setInput('items', [
      { label: 'Store', path: ['/farms', '42', 'store'], icon: 'store' },
      { label: 'Workers', path: ['/farms', '42', 'workers'], icon: 'workers' },
      { label: 'Workspace', path: ['/farms', '42', 'workspace'], icon: 'workspace' },
      { label: 'Insights', path: ['/farms', '42', 'insights'], icon: 'insights' },
      { label: 'Reports', path: ['/farms', '42', 'reports'], icon: 'reports' },
    ]);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelectorAll('.nav-item')).toHaveLength(5);
    await TestBed.inject(Router).navigateByUrl('/farms/42/workspace/stock');
    fixture.detectChanges();

    const activeItems = [...fixture.nativeElement.querySelectorAll('.nav-item.is-active')] as HTMLAnchorElement[];
    expect(activeItems.map((item) => item.textContent.trim())).toEqual(['Workspace']);

    fixture.destroy();
  });
});
