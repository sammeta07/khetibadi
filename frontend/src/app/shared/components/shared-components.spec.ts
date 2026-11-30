import { TestBed } from '@angular/core/testing';
import { EmptyStateComponent } from './empty-state.component';
import { SkeletonLoaderComponent } from './skeleton-loader.component';

describe('EmptyStateComponent', () => {
  it('renders its content and emits the optional action', async () => {
    await TestBed.configureTestingModule({
      imports: [EmptyStateComponent],
    }).compileComponents();

    const fixture = TestBed.createComponent(EmptyStateComponent);
    fixture.componentRef.setInput('title', 'Nothing here yet');
    fixture.componentRef.setInput('subtitle', 'Add a record to get started.');
    fixture.componentRef.setInput('badge', 'Empty');
    fixture.componentRef.setInput('actionLabel', 'Add record');
    fixture.componentRef.setInput('compact', true);
    const action = vi.fn();
    fixture.componentInstance.action.subscribe(action);
    fixture.detectChanges();

    const element = fixture.nativeElement as HTMLElement;
    expect(element.classList.contains('compact')).toBe(true);
    expect(element.querySelector('.empty-title')?.textContent?.trim()).toBe('Nothing here yet');
    expect(element.querySelector('.empty-badge')?.textContent?.trim()).toBe('Empty');
    element.querySelector<HTMLButtonElement>('.empty-action')?.click();
    expect(action).toHaveBeenCalledOnce();
  });
});

describe('SkeletonLoaderComponent', () => {
  it('renders the selected layout and its accessible loading label', async () => {
    await TestBed.configureTestingModule({
      imports: [SkeletonLoaderComponent],
    }).compileComponents();

    const fixture = TestBed.createComponent(SkeletonLoaderComponent);
    fixture.componentRef.setInput('variant', 'daily');
    fixture.detectChanges();

    const element = fixture.nativeElement as HTMLElement;
    expect(element.getAttribute('aria-busy')).toBe('true');
    expect(element.getAttribute('aria-label')).toBe('Loading chunks and fertilizers');
    expect(element.querySelector('.loading-selection-grid')).not.toBeNull();
  });
});
