import { TestBed } from '@angular/core/testing';
import { SkeletonLoaderComponent } from './skeleton-loader.component';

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
    expect(element.querySelector('.daily-skeleton-selection-grid')).not.toBeNull();
  });
});
