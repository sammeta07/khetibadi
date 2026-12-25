import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { FarmWorkspaceComponent } from '../shell/farm-workspace.component';
import { FarmWorkspaceTabComponent } from './farm-workspace-tab.component';

describe('FarmWorkspaceTabComponent', () => {
  it('swaps Reports and Others in the chunk action display order', async () => {
    const chunks = signal([{
      id: 'chunk-1',
      farm_id: 'farm-1',
      plot_code: 'C1',
      actions: ['PLANTATION', 'FERTILIZER', 'HARVESTING', 'REPORTS', 'INSIGHTS', 'USAGE']
        .map((code, index) => ({
          id: code,
          code,
          label: code,
          sortOrder: index,
          isActive: true,
        })),
    }]);
    const workspace = new Proxy({ chunks }, {
      get: (target, key) => key in target ? Reflect.get(target, key) : () => null,
    });

    await TestBed.configureTestingModule({
      imports: [FarmWorkspaceTabComponent],
      providers: [
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              data: { workspaceTab: 'chunks' },
              pathFromRoot: [],
            },
            pathFromRoot: [],
          },
        },
        { provide: Router, useValue: { navigate: vi.fn() } },
        { provide: FarmWorkspaceComponent, useValue: workspace },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(FarmWorkspaceTabComponent);
    const component = fixture.componentInstance;
    const actionCodes = component.chunksWithEntryActionOrder()[0]
      .actions?.map((action) => action.code);

    expect(actionCodes).toEqual([
      'PLANTATION',
      'FERTILIZER',
      'HARVESTING',
      'USAGE',
      'INSIGHTS',
      'REPORTS',
    ]);

    expect(component['allEntryChunksExpanded']()).toBe(true);
    component['toggleEntryChunk']('chunk-1');
    expect(component['isEntryChunkExpanded']('chunk-1')).toBe(false);
    expect(component['allEntryChunksExpanded']()).toBe(false);
    component['toggleAllEntryChunks']();
    expect(component['isEntryChunkExpanded']('chunk-1')).toBe(true);
    component['toggleAllEntryChunks']();
    expect(component['isEntryChunkExpanded']('chunk-1')).toBe(false);

    fixture.destroy();
  });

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
