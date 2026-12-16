import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { App } from './app';
import { appRoutes } from './app.routes';
import { AuthStateService } from './core/auth/auth-state.service';
import { NotificationService } from './core/notifications/notification.service';
import { apiErrorInterceptor } from './core/interceptors/api-error.interceptor';
import { authHeaderInterceptor } from './core/interceptors/auth-header.interceptor';
import { graphqlEndpointInterceptor } from './core/interceptors/graphql-endpoint.interceptor';

describe('App', () => {
  beforeEach(async () => {
    localStorage.clear();
    sessionStorage.clear();
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideHttpClient(withInterceptors([
          authHeaderInterceptor,
          graphqlEndpointInterceptor,
          apiErrorInterceptor,
        ])),
        provideRouter(appRoutes),
      ],
    }).compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('does not mount authenticated chrome while restored credentials are unverified', () => {
    const fixture = TestBed.createComponent(App);
    const authState = TestBed.inject(AuthStateService);
    authState.setAccessToken('restored-token');
    authState.setUser({
      id: 'user-1',
      name: 'Supervisor',
      mobile: null,
      email: 'supervisor@example.com',
      ownedFarms: [],
      managedFarms: [],
      workerFarms: [],
      farmMemberships: [],
    });
    vi.spyOn(fixture.componentInstance, 'ngOnInit').mockImplementation(() => undefined);

    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.topbar')).toBeNull();
    expect(fixture.nativeElement.querySelector('.tabs')).toBeNull();
    expect(fixture.nativeElement.querySelector('.bottom-nav')).toBeNull();
    expect(fixture.nativeElement.querySelector('app-toast-notifications')).not.toBeNull();
  });

  it('omits Workspace and labels the Godown navigation link', () => {
    const fixture = TestBed.createComponent(App);
    vi.spyOn(fixture.componentInstance, 'ngOnInit').mockImplementation(() => undefined);
    const authState = TestBed.inject(AuthStateService);
    authState.setAccessToken('test-token');
    authState.setUser({
      id: 'user-1',
      name: 'Supervisor',
      mobile: null,
      email: 'supervisor@example.com',
      ownedFarms: [],
      managedFarms: [],
      workerFarms: [],
      farmMemberships: [],
    });
    authState.markAuthenticatedSessionReady();

    fixture.detectChanges();

    const navigation = fixture.nativeElement.querySelector('.bottom-nav') as HTMLElement;
    expect(navigation.textContent).not.toContain('Workspace');
    expect(navigation.textContent).toContain('Godown');
    expect(navigation.textContent).not.toContain('Stock In');
  });

  it('shows login error notifications without an authenticated session', async () => {
    const fixture = TestBed.createComponent(App);
    await TestBed.inject(Router).navigateByUrl('/login');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.auth-layout')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.topbar')).toBeNull();
    expect(fixture.nativeElement.querySelector('.tabs')).toBeNull();
    expect(fixture.nativeElement.querySelector('.bottom-nav')).toBeNull();
    TestBed.inject(NotificationService).error('Email/mobile or password is incorrect.');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.toast-error .toast-message')?.textContent)
      .toContain('Email/mobile or password is incorrect.');
  });

  it('should render title', async () => {
    const fixture = TestBed.createComponent(App);
    await TestBed.inject(Router).navigateByUrl('/login');
    fixture.detectChanges();
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('h1')?.textContent).toContain('खेती का हिसाब, आसान');
  });

  it('should show password-based account registration after selecting create account', async () => {
    const fixture = TestBed.createComponent(App);
    await TestBed.inject(Router).navigateByUrl('/login');
    fixture.detectChanges();
    const createAccountButton = [...fixture.nativeElement.querySelectorAll('button')]
      .find((button: HTMLButtonElement) => button.textContent?.includes('Create a new account')) as HTMLButtonElement;
    createAccountButton.click();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(fixture.nativeElement.textContent).toContain('Create an account');
    expect(fixture.nativeElement.querySelector('input[formControlName="name"]')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('input[formControlName="email"]')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('input[formControlName="mobile"]')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('input[formControlName="confirmPassword"]')).not.toBeNull();
  });
});
