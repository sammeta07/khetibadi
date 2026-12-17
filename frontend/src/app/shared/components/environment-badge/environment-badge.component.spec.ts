import { TestBed } from '@angular/core/testing';
import { EnvironmentBadgeComponent } from './environment-badge.component';

describe('EnvironmentBadgeComponent', () => {
  it.each([
    ['test', 'TEST', 'environment-badge-test'],
    ['stage', 'STAGE', 'environment-badge-stage'],
  ])('renders the %s badge style', async (environmentName, label, styleClass) => {
    await TestBed.configureTestingModule({
      imports: [EnvironmentBadgeComponent],
    }).compileComponents();

    const fixture = TestBed.createComponent(EnvironmentBadgeComponent);
    fixture.componentRef.setInput('environmentName', environmentName);
    fixture.detectChanges();

    const badge = fixture.nativeElement.querySelector('.environment-badge') as HTMLElement;
    expect(badge.textContent?.trim()).toBe(label);
    expect(badge.classList).toContain(styleClass);
  });

  it.each(['prod', 'production', 'local'])('renders no badge for %s', async (environmentName) => {
    await TestBed.configureTestingModule({
      imports: [EnvironmentBadgeComponent],
    }).compileComponents();

    const fixture = TestBed.createComponent(EnvironmentBadgeComponent);
    fixture.componentRef.setInput('environmentName', environmentName);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.environment-badge')).toBeNull();
  });
});
