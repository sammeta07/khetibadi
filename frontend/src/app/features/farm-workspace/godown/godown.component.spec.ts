import { TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { ExportDispatchService } from '../../dashboard/export-dispatch/export-dispatch.service';
import { GodownComponent } from './godown.component';
import { GodownService } from './godown.service';

describe('GodownComponent', () => {
  it('resets incompatible item units and plantation variety when the category changes', async () => {
    await TestBed.configureTestingModule({
      imports: [GodownComponent],
      providers: [
        { provide: ActivatedRoute, useValue: {} },
        { provide: GodownService, useValue: {} },
        { provide: ExportDispatchService, useValue: {} },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(GodownComponent);
    const component = fixture.componentInstance;
    component.itemForm = {
      name: 'Banana plant',
      category: 'PLANTATION',
      variety: 'Cavendish',
      unit: 'plant',
      isReturnable: false,
    };

    component.onItemCategoryChange('FERTILIZER');

    expect(component.itemForm.variety).toBe('');
    expect(component.itemForm.unit).toBe('bag');
    expect(component.units).toEqual(['bag', 'kg', 'litre', 'bottle']);

    fixture.destroy();
  });
});
