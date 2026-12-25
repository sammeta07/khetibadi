import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AppTopBarComponent } from './app-top-bar.component';

describe('AppTopBarComponent', () => {
  it('renders its title and emits settings and sign-out actions', async () => {
    await TestBed.configureTestingModule({
      imports: [AppTopBarComponent],
      providers: [provideRouter([])],
    }).compileComponents();

    const fixture = TestBed.createComponent(AppTopBarComponent);
    fixture.componentRef.setInput('title', 'KhetiBadi');
    const logoutClick = vi.fn();
    const settingsClick = vi.fn();
    fixture.componentInstance.logoutClick.subscribe(logoutClick);
    fixture.componentInstance.settingsClick.subscribe(settingsClick);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.brand-small').textContent).toContain('KhetiBadi');
    (fixture.nativeElement.querySelector('[aria-label="Sign out"]') as HTMLButtonElement).click();
    (fixture.nativeElement.querySelector('[aria-label="Settings"]') as HTMLButtonElement).click();

    expect(logoutClick).toHaveBeenCalledOnce();
    expect(settingsClick).toHaveBeenCalledOnce();

    fixture.destroy();
  });

  it('disables sign out while logout is busy', async () => {
    await TestBed.configureTestingModule({
      imports: [AppTopBarComponent],
      providers: [provideRouter([])],
    }).compileComponents();

    const fixture = TestBed.createComponent(AppTopBarComponent);
    fixture.componentRef.setInput('logoutBusy', true);
    fixture.detectChanges();

    expect((fixture.nativeElement.querySelector('[aria-label="Sign out"]') as HTMLButtonElement).disabled)
      .toBe(true);
  });
});
