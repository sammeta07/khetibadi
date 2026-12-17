import { TestBed } from '@angular/core/testing';
import type { ChunkPlantation } from './farm-workspace.service';
import { FarmWorkspaceComponent } from './farm-workspace.component';
import { FarmWorkspaceService } from './farm-workspace.service';
import { GodownService } from '../farm-workspace/godown/godown.service';
import { AuthStateService } from '../../core/auth/auth-state.service';
import { NotificationService } from '../../core/notifications/notification.service';
import { ActivatedRoute, Router } from '@angular/router';

describe('FarmWorkspaceComponent', () => {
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
