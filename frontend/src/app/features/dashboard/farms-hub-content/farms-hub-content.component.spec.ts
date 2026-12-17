import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { FarmsHubComponent } from '../farms-hub/dashboard.component';
import { FarmsHubContentComponent } from './farms-hub-content.component';

describe('FarmsHubContentComponent', () => {
  it('updates the active tab from route data and formats assigned chunk labels', async () => {
    const routeData = new BehaviorSubject({ hubTab: 'owned' });

    await TestBed.configureTestingModule({
      imports: [FarmsHubContentComponent],
      providers: [
        { provide: ActivatedRoute, useValue: { data: routeData.asObservable() } },
        {
          provide: FarmsHubComponent,
          useValue: { loading: signal(false), chunkActions: signal([]) },
        },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(FarmsHubContentComponent);
    const component = fixture.componentInstance;
    component.ngOnInit();

    expect(component['activeTab']()).toBe('owned');
    routeData.next({ hubTab: 'invitations' });
    expect(component['activeTab']()).toBe('invitations');
    expect(component['assignedChunkLabel']([
      { id: 'chunk-1', chunk_code: 'C1', area_size: 1 },
      { id: 'chunk-2', chunk_code: 'C2', area_size: 2 },
    ])).toBe('C1, C2');

    fixture.destroy();
  });
});
