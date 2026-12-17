import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { FarmWorkspaceComponent } from '../farm-workspace/farm-workspace.component';
import { FarmWorkspaceTabComponent } from './farm-workspace-tab.component';

describe('FarmWorkspaceTabComponent', () => {
  it('initializes its tab and normalized farm ID from route snapshots', async () => {
    const workspace = new Proxy({}, { get: () => () => null });
    const route = {
      snapshot: {
        data: { workspaceTab: 'entry' },
        pathFromRoot: [
          { paramMap: { get: () => null } },
          { paramMap: { get: () => '42' } },
        ],
      },
      pathFromRoot: [],
    };

    await TestBed.configureTestingModule({
      imports: [FarmWorkspaceTabComponent],
      providers: [
        { provide: ActivatedRoute, useValue: route },
        { provide: Router, useValue: { navigate: vi.fn() } },
        { provide: FarmWorkspaceComponent, useValue: workspace },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(FarmWorkspaceTabComponent);

    expect(fixture.componentInstance.activeTab()).toBe('entry');
    expect(fixture.componentInstance.farmId()).toBe('42');

    fixture.destroy();
  });
});
