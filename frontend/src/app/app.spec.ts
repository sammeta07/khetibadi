import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { App } from './app';
import { appRoutes } from './app.routes';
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
