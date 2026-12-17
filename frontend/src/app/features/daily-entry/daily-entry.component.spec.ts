import { TestBed } from '@angular/core/testing';
import { AuthStateService } from '../../core/auth/auth-state.service';
import { NotificationService } from '../../core/notifications/notification.service';
import type { GodownStock } from '../farm-workspace/godown/godown.service';
import { FarmMasterData } from '../../shared/models/farm.models';
import { AppUser } from '../../shared/models/user.models';
import { DailyEntryService } from './daily-entry.service';
import { DailyEntryComponent } from './daily-entry.component';

describe('DailyEntryComponent', () => {
  it('clears a zero fertilizer quantity on focus and restores it only when left empty', async () => {
    const authState = new AuthStateService();
    const entryService = {
      getFarmMasterData: vi.fn(),
      getGodownStockSummary: vi.fn(),
      saveDailyEntries: vi.fn(),
    };
    await TestBed.configureTestingModule({
      imports: [DailyEntryComponent],
      providers: [
        { provide: AuthStateService, useValue: authState },
        { provide: DailyEntryService, useValue: entryService },
        { provide: NotificationService, useValue: { success: vi.fn(), error: vi.fn() } },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(DailyEntryComponent);
    fixture.componentRef.setInput('farmFertilizers', [{
      id: '21',
      farm_id: '1',
      name: 'Urea',
      default_unit: 'kg',
      totalQuantity: 100,
      usedQuantity: 0,
      remainingQuantity: 100,
      is_active: true,
    }]);
    fixture.detectChanges();

    const control = fixture.componentInstance['fertilizerControls']()[0];
    fixture.componentInstance['onFertilizerQuantityFocus'](control, new FocusEvent('focus'));
    expect(control.quantity.value).toBeNull();
    fixture.componentInstance['onFertilizerQuantityBlur'](control);
    expect(control.quantity.value).toBe(0);

    fixture.componentInstance['onFertilizerQuantityFocus'](control, new FocusEvent('focus'));
    control.quantity.setValue(12.5);
    fixture.componentInstance['onFertilizerQuantityBlur'](control);
    expect(control.quantity.value).toBe(12.5);
  });

  it('requires a chunk and inventory selection, then resets after saving', async () => {
    const masterData: FarmMasterData = {
      farm: { id: '1', owner_id: '2', farm_name: 'North Farm', location: null },
      plots: [
        { id: '12', farm_id: '1', plot_code: 'C1', is_active: true, isDisabled: false },
        { id: '13', farm_id: '1', plot_code: 'C2', is_active: true, isDisabled: true },
      ],
      fertilizers: [
        {
          id: '21', farm_id: '1', name: 'Urea', default_unit: 'kg',
          totalQuantity: 100, usedQuantity: 0, remainingQuantity: 100, is_active: true,
        },
        {
          id: '22', farm_id: '1', name: 'DAP', default_unit: 'kg',
          totalQuantity: 0, usedQuantity: 0, remainingQuantity: 0, is_active: false,
        },
      ],
      workers: [],
    };
    const getFarmMasterData = vi.fn().mockResolvedValue(masterData);
    const godownStock = ['Urea', 'Potassium', 'Calcium', 'Iron', 'Zinc', 'Boron']
      .map<GodownStock>((name, index) => ({
        itemId: `stock-${index}`,
        name,
        category: 'FERTILIZER_PESTICIDE',
        unit: 'kg',
        purchasedQty: 10,
        usedQty: 0,
        availableQty: 10,
        avgUnitCost: 0,
        stockValue: 0,
      }));
    const getGodownStockSummary = vi.fn().mockResolvedValue(godownStock);
    const saveDailyEntries = vi.fn().mockResolvedValue(true);
    const entryService = { getFarmMasterData, getGodownStockSummary, saveDailyEntries };
    const user: AppUser = {
      id: '2',
      name: 'Supervisor',
      mobile: '+919876543210',
      email: null,
      ownedFarms: [],
      managedFarms: [masterData.farm],
      workerFarms: [],
      farmMemberships: [{ role: 'SUPERVISOR', farm: masterData.farm }],
    };
    const authState = new AuthStateService();
    authState.setUser(user);
    authState.setActiveFarmId(masterData.farm.id);

    await TestBed.configureTestingModule({
      imports: [DailyEntryComponent],
      providers: [
        { provide: AuthStateService, useValue: authState },
        { provide: DailyEntryService, useValue: entryService },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(DailyEntryComponent);
    const stockChanges: Array<{ fertilizerId: string; quantity: number }> = [];
    fixture.componentInstance.stockConsumed.subscribe((items) => stockChanges.push(...items));
    fixture.componentRef.setInput('farmFertilizers', masterData.fertilizers);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    authState.setUser({ ...user });
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.componentInstance['loading']()).toBe(false);
    expect(fixture.componentInstance['errorMessage']()).toBe('');
    expect(fixture.componentInstance['canEdit']()).toBe(true);
    expect(fixture.componentInstance['selectablePlots']()).toHaveLength(1);
    expect(getFarmMasterData).toHaveBeenCalledTimes(1);
    expect(fixture.nativeElement.querySelector('textarea')).toBeNull();
    expect(fixture.nativeElement.querySelectorAll('.entry-form fieldset.choice-group')).toHaveLength(3);
    expect(fixture.nativeElement.querySelectorAll('.fertilizer-quantity input')).toHaveLength(1);
    expect(fixture.nativeElement.querySelector('.fertilizer-quantity input').disabled).toBe(true);
    expect(fixture.nativeElement.querySelector('.fertilizer-row select')).toBeNull();
    expect(fixture.nativeElement.querySelector('.entry-save-hint').textContent).toContain(
      'Select at least one chunk and one inventory item',
    );
    expect(fixture.nativeElement.querySelectorAll('.fertilizer-row')).toHaveLength(1);
    expect(fixture.nativeElement.querySelectorAll('.plot-toggle')).toHaveLength(1);
    expect(fixture.nativeElement.querySelector('.fertilizer-name').textContent.trim()).toBe('Urea');
    expect(fixture.nativeElement.textContent).not.toContain('C2');
    expect(fixture.nativeElement.querySelector('.fertilizer-quantity-unit')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Chunks (0 selected)');
    expect(fixture.nativeElement.textContent).toContain('Godown Items (0 selected)');
    fixture.componentRef.setInput('farmFertilizers', [
      {
        id: '21', farm_id: '1', name: 'Urea', default_unit: 'kg',
        totalQuantity: 100, usedQuantity: 0, remainingQuantity: 100, is_active: true,
      },
      {
        id: '23', farm_id: '1', name: 'Potassium', default_unit: 'kg',
        totalQuantity: 0, usedQuantity: 0, remainingQuantity: 0, is_active: true,
      },
      {
        id: '24', farm_id: '1', name: 'Calcium Ammonium Nitrate', default_unit: 'kg',
        totalQuantity: 0, usedQuantity: 0, remainingQuantity: 0, is_active: false,
      },
    ]);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    fixture.componentRef.setInput('farmFertilizers', [
      ...['Urea', 'Potassium', 'Calcium', 'Iron', 'Zinc', 'Boron'].map((name, index) => ({
        id: `search-${index}`,
        farm_id: '1',
        name,
        default_unit: 'kg',
        totalQuantity: 0,
        usedQuantity: 0,
        remainingQuantity: 0,
        is_active: true,
      })),
    ]);
    fixture.detectChanges();
    const godownSearch = fixture.nativeElement.querySelector(
      '[aria-label="Available Godown items"] input[aria-label="Search Godown items"]',
    ) as HTMLInputElement;
    expect(godownSearch).not.toBeNull();
    godownSearch.value = 'potassium';
    godownSearch.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();
    const filteredGodownItems = fixture.nativeElement.querySelectorAll('.godown-entry-card.available');
    expect(filteredGodownItems).toHaveLength(1);
    expect(filteredGodownItems[0].textContent).toContain('Potassium');
    godownSearch.value = '';
    godownSearch.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.componentRef.setInput('farmFertilizers', [
      {
        id: '21', farm_id: '1', name: 'Urea', default_unit: 'kg',
        totalQuantity: 100, usedQuantity: 0, remainingQuantity: 100, is_active: true,
      },
      {
        id: '23', farm_id: '1', name: 'Potassium', default_unit: 'kg',
        totalQuantity: 0, usedQuantity: 0, remainingQuantity: 0, is_active: true,
      },
      {
        id: '24', farm_id: '1', name: 'Calcium Ammonium Nitrate', default_unit: 'kg',
        totalQuantity: 0, usedQuantity: 0, remainingQuantity: 0, is_active: false,
      },
    ]);
    fixture.detectChanges();
    const fertilizerSelectAll = fixture.nativeElement.querySelector(
      '.fertilizer-choice .select-all-toggle input',
    ) as HTMLInputElement;
    const component = fixture.componentInstance;
    const fertilizerControls = fixture.componentInstance['fertilizerControls']();
    expect(component['sortedFertilizerControls']().map((control) => control.fertilizer.name)).toEqual([
      'Urea',
      'Potassium',
    ]);
    component['setFertilizerSortOrder']('asc');
    expect(component['sortedFertilizerControls']().map((control) => control.fertilizer.name)).toEqual([
      'Potassium',
      'Urea',
    ]);
    component['setFertilizerSortOrder']('desc');
    expect(component['sortedFertilizerControls']().map((control) => control.fertilizer.name)).toEqual([
      'Urea',
      'Potassium',
    ]);
    component['setFertilizerSortOrder']('default');
    expect(fertilizerSelectAll.checked).toBe(false);
    expect(fertilizerSelectAll.indeterminate).toBe(false);
    fertilizerControls[0].selected.setValue(true);
    fixture.componentInstance['onFertilizerChange']();
    fixture.detectChanges();
    component['setFertilizerSortOrder']('asc');
    expect(component['sortedFertilizerControls']().map((control) => control.fertilizer.name)).toEqual([
      'Urea',
      'Potassium',
    ]);
    expect(component['sortedFertilizerControls']().find(
      (control) => control.fertilizer.id === '21',
    )?.selected.value).toBe(true);
    component['setFertilizerSortOrder']('default');
    fixture.detectChanges();
    expect(fixture.componentInstance['someFertilizersSelected']()).toBe(true);
    expect(fertilizerSelectAll.checked).toBe(false);
    expect(fertilizerSelectAll.indeterminate).toBe(true);
    fertilizerSelectAll.click();
    fixture.detectChanges();
    expect(fertilizerControls[0].selected.value).toBe(true);
    expect(fertilizerControls[1].selected.value).toBe(true);
    expect(fertilizerSelectAll.checked).toBe(true);
    expect(fertilizerSelectAll.indeterminate).toBe(false);
    fertilizerSelectAll.click();
    fixture.detectChanges();
    expect(fertilizerControls[0].selected.value).toBe(false);
    expect(fertilizerControls[1].selected.value).toBe(false);
    expect(fixture.nativeElement.textContent).not.toContain('Calcium Ammonium Nitrate');
    fixture.componentRef.setInput('farmFertilizers', masterData.fertilizers);
    fixture.detectChanges();
    fixture.componentInstance['toggleAllChunks']();
    expect(fixture.componentInstance['plotSelection']()['12'].value).toBe(true);
    expect(fixture.componentInstance['plotSelection']()['13'].value).toBe(false);
    fixture.componentInstance['toggleAllChunks']();
    expect(fixture.componentInstance['plotSelection']()['12'].value).toBe(false);
    expect(fixture.componentInstance['plotSelection']()['13'].value).toBe(false);
    await fixture.componentInstance['save']();
    expect(saveDailyEntries).not.toHaveBeenCalled();

    fixture.componentInstance['plotSelection']()['12'].setValue(true);
    fixture.componentInstance['refreshFormState']();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('button[type="submit"]').disabled).toBe(true);
    await fixture.componentInstance['save']();
    expect(saveDailyEntries).not.toHaveBeenCalled();

    const fertilizerControl = fixture.componentInstance['fertilizerControls']()[0];
    expect(fixture.componentInstance['canSave']()).toBe(false);
    fertilizerControl.selected.setValue(true);
    fixture.componentInstance['onFertilizerChange']();
    expect(fixture.componentInstance['canSave']()).toBe(false);
    expect(fertilizerControl.quantity.enabled).toBe(true);
    fertilizerControl.quantity.setValue(12.5);
    fixture.componentInstance['refreshFormState']();
    expect(fixture.componentInstance['canSave']()).toBe(true);
    expect(fixture.componentInstance['stockPreview'](fertilizerControl)).toMatchObject({
      chunkCount: 1,
      totalQuantity: 12.5,
      remainingAfter: 87.5,
      exceeds: false,
    });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('button[type="submit"]').disabled).toBe(false);
    expect(fixture.nativeElement.querySelector('button[type="submit"]').textContent).toContain(
      'Save Entry (1 Chunk • 1 Item)',
    );
    await fixture.componentInstance['save']();

    expect(saveDailyEntries).toHaveBeenCalledTimes(1);
    expect(saveDailyEntries.mock.calls[0][0]).toEqual(expect.objectContaining({
      farmId: '1',
      chunkIds: ['12'],
      items: [{ fertilizerId: '21', unit: 'kg', quantity: 12.5 }],
    }));
    expect(fixture.componentInstance['plotSelection']()['12'].value).toBe(false);
    expect(fertilizerControl.selected.value).toBe(false);
    expect(fertilizerControl.quantity.value).toBe(0);
    expect(stockChanges).toEqual([{ fertilizerId: '21', quantity: 12.5 }]);

    fixture.componentInstance['plotSelection']()['12'].setValue(true);
    fertilizerControl.selected.setValue(true);
    fixture.componentInstance['onFertilizerChange']();
    fertilizerControl.quantity.setValue(100.01);
    fixture.componentInstance['refreshFormState']();
    expect(fixture.componentInstance['canSave']()).toBe(false);
    await fixture.componentInstance['save']();
    expect(saveDailyEntries).toHaveBeenCalledTimes(1);
    expect(fixture.componentInstance['errorMessage']()).toContain('Urea needs 100.01 kg');

    fixture.componentRef.setInput('farmFertilizers', [{
      id: '22',
      farm_id: '1',
      name: 'DAP',
      default_unit: 'kg',
      totalQuantity: 0,
      usedQuantity: 0,
      remainingQuantity: 0,
      is_active: true,
    }]);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.fertilizer-name').textContent.trim()).toBe('Dap');
    expect(getFarmMasterData).toHaveBeenCalledTimes(1);

    fixture.componentInstance['applyMasterData']({
      ...masterData,
      plots: [{ id: '13', farm_id: '1', plot_code: 'C2', is_active: true, isDisabled: true }],
    });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.plot-toggle')).toHaveLength(0);
    expect(fixture.nativeElement.textContent).not.toContain('C2');
    expect(fixture.nativeElement.textContent).toContain('No active chunks available');

    const savedPlots = [
      { id: '32', farm_id: '1', plot_code: 'C2', is_active: true, isDisabled: false },
      { id: '31', farm_id: '1', plot_code: 'C10', is_active: true, isDisabled: false },
      { id: '30', farm_id: '1', plot_code: 'C1', is_active: true, isDisabled: false },
      { id: '33', farm_id: '1', plot_code: 'C3', is_active: true, isDisabled: true },
    ];
    fixture.componentInstance['applyMasterData']({ ...masterData, plots: savedPlots });
    expect(component['sortedPlots']().map((plot) => plot.plot_code)).toEqual(['C2', 'C10', 'C1']);

    component['setChunkSortOrder']('asc');
    expect(component['sortedPlots']().map((plot) => plot.plot_code)).toEqual(['C1', 'C2', 'C10']);
    fixture.detectChanges();
    const plotLabels = fixture.nativeElement.querySelectorAll(
      '.plot-toggle > span',
    ) as NodeListOf<HTMLElement>;
    expect(Array.from(plotLabels, (span) => span.textContent?.trim())).toEqual(['C1', 'C2', 'C10']);
    expect(fixture.nativeElement.querySelectorAll('.chunk-sort-controls button')[0].textContent.trim()).toBe('Default');
    expect(fixture.nativeElement.querySelectorAll('.chunk-sort-controls button')[0].title).toBe('Default Order');

    component['setChunkSortOrder']('desc');
    expect(component['sortedPlots']().map((plot) => plot.plot_code)).toEqual(['C10', 'C2', 'C1']);
    expect(component['plots']().map((plot) => plot.plot_code)).toEqual(['C2', 'C10', 'C1', 'C3']);

    const chunkSelectAll = fixture.nativeElement.querySelector(
      '.chunk-choice .select-all-toggle input',
    ) as HTMLInputElement;
    component['plotSelection']()['32'].setValue(true);
    component['onChunkChange']();
    fixture.detectChanges();
    expect(chunkSelectAll.checked).toBe(false);
    expect(chunkSelectAll.indeterminate).toBe(true);
    chunkSelectAll.click();
    fixture.detectChanges();
    expect(component['allChunksSelected']()).toBe(true);
    expect(component['plotSelection']()['33'].value).toBe(false);
    expect(chunkSelectAll.indeterminate).toBe(false);
    component['toggleAllChunks']();
    expect(component['allChunksSelected']()).toBe(false);
    expect(component['plotSelection']()['33'].value).toBe(false);
  });
});
