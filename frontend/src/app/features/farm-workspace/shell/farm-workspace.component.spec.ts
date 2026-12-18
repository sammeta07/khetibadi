import { TestBed } from '@angular/core/testing';
import type { ChunkPlantation } from './farm-workspace.service';
import { FarmWorkspaceComponent } from './farm-workspace.component';
import { FarmWorkspaceService } from './farm-workspace.service';
import { GodownService } from '../godown/godown.service';
import { AuthStateService } from '../../../core/auth/auth-state.service';
import { NotificationService } from '../../../core/notifications/notification.service';
import { ChunkActionsService } from '../chunk-actions.service';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { of } from 'rxjs';

describe('FarmWorkspaceComponent', () => {
  it('keeps configured chunk actions intact when loading Insights context', async () => {
    const insightChunks = [{
      id: 'chunk-1',
      farm_id: '42',
      plot_code: 'C1',
      area_size: null,
    }];
    const workspaceService = {
      getInsightsContext: vi.fn().mockResolvedValue({
        farm: { id: '42', owner_id: 'user-1', farm_name: 'Test farm', location: null },
        chunks: insightChunks,
        members: [{ user_id: 'user-1', name: 'Owner', role: 'OWNER', is_active: true }],
      }),
    };
    const configuredChunk = {
      id: 'chunk-1',
      farm_id: '42',
      plot_code: 'C1',
      actions: [{
        id: 'action-1',
        code: 'SETUP' as const,
        label: 'Setup',
        sortOrder: 1,
        isActive: true,
      }],
    };

    await TestBed.configureTestingModule({
      imports: [FarmWorkspaceComponent],
      providers: [
        {
          provide: ActivatedRoute,
          useValue: {
            paramMap: of(convertToParamMap({ farmId: '42' })),
            snapshot: { firstChild: { routeConfig: { path: 'insights' } } },
          },
        },
        { provide: Router, useValue: { url: '/farms/42/insights' } },
        {
          provide: AuthStateService,
          useValue: {
            farms: () => [{
              id: '42',
              farm_name: 'Test farm',
              location: null,
              role: 'Owner',
            }],
            user: () => ({ id: 'user-1' }),
            setActiveFarmId: vi.fn(),
          },
        },
        { provide: NotificationService, useValue: { error: vi.fn() } },
        { provide: FarmWorkspaceService, useValue: workspaceService },
        { provide: GodownService, useValue: {} },
        { provide: ChunkActionsService, useValue: { getActive: vi.fn() } },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(FarmWorkspaceComponent);
    const component = fixture.componentInstance;
    component.chunks.set([configuredChunk]);

    await component.ngOnInit();
    await component.loadInsightsContext();

    expect(component.chunks()).toEqual([configuredChunk]);
    expect(component.chunks()[0].actions).toEqual(configuredChunk.actions);
    expect(component.insightsContext()?.chunks).toEqual(insightChunks);

    fixture.destroy();
  });

  it('does not load workspace-only data on the Godown route', async () => {
    const workspaceService = {
      getMasterData: vi.fn(),
      getPlantations: vi.fn(),
      getChunkActionEntries: vi.fn(),
    };
    const godownService = {
      getChunkInputCosts: vi.fn(),
    };

    await TestBed.configureTestingModule({
      imports: [FarmWorkspaceComponent],
      providers: [
        {
          provide: ActivatedRoute,
          useValue: {
            paramMap: of(convertToParamMap({ farmId: '42' })),
            snapshot: { firstChild: { routeConfig: { path: 'godown' } } },
          },
        },
        { provide: Router, useValue: { url: '/farms/42/godown' } },
        {
          provide: AuthStateService,
          useValue: {
            farms: () => [{
              id: '42',
              farm_name: 'Test farm',
              location: null,
              role: 'Owner',
            }],
            setActiveFarmId: vi.fn(),
          },
        },
        { provide: NotificationService, useValue: {} },
        { provide: FarmWorkspaceService, useValue: workspaceService },
        { provide: GodownService, useValue: godownService },
        { provide: ChunkActionsService, useValue: { getActive: vi.fn() } },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(FarmWorkspaceComponent);
    await fixture.componentInstance.ngOnInit();

    expect(workspaceService.getMasterData).not.toHaveBeenCalled();
    expect(workspaceService.getPlantations).not.toHaveBeenCalled();
    expect(workspaceService.getChunkActionEntries).not.toHaveBeenCalled();
    expect(godownService.getChunkInputCosts).not.toHaveBeenCalled();
    expect(fixture.componentInstance.farm()?.farm_name).toBe('Test farm');

    fixture.destroy();
  });

  it('groups matching harvest plantations by normalized output name', async () => {
    await TestBed.configureTestingModule({
      imports: [FarmWorkspaceComponent],
      providers: [
        { provide: ActivatedRoute, useValue: {} },
        { provide: Router, useValue: {} },
        { provide: AuthStateService, useValue: { farms: [] } },
        { provide: NotificationService, useValue: {} },
        { provide: FarmWorkspaceService, useValue: {} },
        { provide: GodownService, useValue: {} },
        { provide: ChunkActionsService, useValue: { getActive: vi.fn() } },
      ],
    }).compileComponents();

    const component = TestBed.createComponent(FarmWorkspaceComponent).componentInstance;
    component.plantations.set([
      makePlantation('plantation-1', ' Mango ', 5, 1, 'FRUIT'),
      makePlantation('plantation-2', 'mango', 2, 2, 'FRUIT'),
      makePlantation('plantation-3', 'Mango', 9, 1, 'GRAIN'),
      makePlantation('plantation-4', 'Mango', 4, 0, 'FRUIT'),
    ]);

    expect(component.harvestPlantationsFor('chunk-1', 'FRUIT')).toEqual([{
      plantationId: 'plantation-1',
      outputName: 'Mango',
      outputType: 'FRUIT',
      expectedQuantity: 7,
      unit: 'kg',
    }]);
  });
});

function makePlantation(
  id: string,
  outputName: string,
  expectedYieldQty: number,
  plantCount: number,
  expectedYieldType: ChunkPlantation['expected_yield_type'],
): ChunkPlantation {
  return {
    id,
    chunk_id: 'chunk-1',
    farm_id: 'farm-1',
    plant_name: outputName,
    output_name: outputName,
    plant_category: null,
    plant_count: plantCount,
    expected_yield_type: expectedYieldType,
    expected_yield_qty: expectedYieldQty,
    expected_yield_unit: 'kg',
    planted_date: null,
    created_by: 'user-1',
  };
}
