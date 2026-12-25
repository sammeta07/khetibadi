import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, RouterOutlet, type Routes } from '@angular/router';
import { AuthStateService } from '../../../core/auth/auth-state.service';
import { FarmsHubComponent } from './farms-hub.component';
import { InvitationsShellComponent } from './invitations-shell.component';

@Component({
  standalone: true,
  imports: [RouterOutlet],
  template: '<router-outlet />',
})
class TestRootComponent {}

@Component({
  standalone: true,
  template: '',
})
class TestInvitationPageComponent {}

describe('InvitationsShellComponent', () => {
  it('highlights the active received or sent route', async () => {
    const routes: Routes = [{
      path: 'invitations',
      component: InvitationsShellComponent,
      children: [
        { path: 'received', component: TestInvitationPageComponent },
        { path: 'sent', component: TestInvitationPageComponent },
      ],
    }];
    const hubStub = {
      receivedInvitations: [{ id: 'received' }],
      sentInvitations: [{ id: 'sent' }, { id: 'sent-2' }],
    };

    await TestBed.configureTestingModule({
      imports: [TestRootComponent, InvitationsShellComponent],
      providers: [
        provideRouter(routes),
        { provide: FarmsHubComponent, useValue: hubStub },
        { provide: AuthStateService, useValue: { user: () => ({ name: 'Veera' }) } },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(TestRootComponent);
    fixture.detectChanges();
    await TestBed.inject(Router).navigateByUrl('/invitations/sent');
    await fixture.whenStable();
    fixture.detectChanges();
    expect(TestBed.inject(Router).url).toBe('/invitations/sent');

    const links = Array.from(
      fixture.nativeElement.querySelectorAll('a') as NodeListOf<HTMLAnchorElement>,
    );
    expect(links.find((link) => link.textContent.includes('Received'))
      ?.classList.contains('active')).toBe(false);
    expect(links.find((link) => link.textContent.includes('Sent'))
      ?.classList.contains('active')).toBe(true);
    expect(links[0].textContent).toContain('1');
    expect(links[1].textContent).toContain('2');
    expect(fixture.nativeElement.querySelector('.welcome-label')?.textContent).toContain('Welcome');
    expect(fixture.nativeElement.querySelector('h1')?.textContent).toContain('Veera');
    expect(fixture.nativeElement.querySelector('.add-farm-button')).toBeNull();

    fixture.destroy();
  });
});
