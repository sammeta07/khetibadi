import { TestBed } from '@angular/core/testing';
import { AuthStateService } from '../../core/auth/auth-state.service';
import { AppUser, FarmMasterData } from '../../shared/models/domain.models';
import { DailyEntryService } from './daily-entry.service';
import { DailyEntryComponent } from './daily-entry.component';

describe('DailyEntryComponent', () => {
  it('requires a chunk and fertilizer selection, then resets after saving', async () => {
    const masterData: FarmMasterData = {
      farm: { id: '1', owner_id: '2', farm_name: 'North Farm', location: null },
      plots: [
        { id: '12', farm_id: '1', plot_code: 'C1', is_active: true, isDisabled: false },
        { id: '13', farm_id: '1', plot_code: 'C2', is_active: true, isDisabled: true },
      ],
      fertilizers: [
        { id: '21', farm_id: '1', name: 'Urea', default_unit: 'kg', is_active: true },
        { id: '22', farm_id: '1', name: 'DAP', default_unit: 'kg', is_active: false },
      ],
      workers: [],
    };
    const getFarmMasterData = vi.fn().mockResolvedValue(masterData);
    const saveDailyEntries = vi.fn().mockResolvedValue(true);
    const entryService = { getFarmMasterData, saveDailyEntries };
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
    fixture.componentRef.setInput('activeFertilizers', masterData.fertilizers);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(getFarmMasterData).toHaveBeenCalledTimes(1);
    expect(fixture.nativeElement.querySelector('textarea')).toBeNull();
    expect(fixture.nativeElement.querySelectorAll('.entry-selection-grid fieldset')).toHaveLength(2);
    expect(fixture.nativeElement.querySelector('input[placeholder="Qty"]')).toBeNull();
    expect(fixture.nativeElement.querySelector('.fertilizer-row select')).toBeNull();
    expect(fixture.nativeElement.querySelector('.entry-save-hint')).toBeNull();
    expect(fixture.nativeElement.querySelectorAll('.fertilizer-row')).toHaveLength(1);
    expect(fixture.nativeElement.querySelectorAll('.plot-toggle')).toHaveLength(1);
    expect(fixture.nativeElement.querySelector('.fertilizer-select span').textContent.trim()).toBe('Urea');
    expect(fixture.nativeElement.textContent).not.toContain('C2');
    fixture.componentInstance['toggleAllChunks']();
    expect(fixture.componentInstance['plotSelection']()['12'].value).toBe(true);
    fixture.componentInstance['toggleAllChunks']();
    expect(fixture.componentInstance['plotSelection']()['12'].value).toBe(false);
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
    fixture.componentInstance['refreshFormState']();
    expect(fixture.componentInstance['canSave']()).toBe(true);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('button[type="submit"]').disabled).toBe(false);
    await fixture.componentInstance['save']();

    expect(saveDailyEntries).toHaveBeenCalledTimes(1);
    expect(saveDailyEntries.mock.calls[0][0]).toEqual(expect.objectContaining({
      farmId: '1',
      chunkIds: ['12'],
      items: [{ fertilizerId: '21', unit: 'kg' }],
    }));
    expect(fixture.componentInstance['plotSelection']()['12'].value).toBe(false);
    expect(fertilizerControl.selected.value).toBe(false);

    fixture.componentRef.setInput('activeFertilizers', [{
      id: '22',
      farm_id: '1',
      name: 'DAP',
      default_unit: 'kg',
      is_active: true,
    }]);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.fertilizer-select span').textContent.trim()).toBe('Dap');
    expect(getFarmMasterData).toHaveBeenCalledTimes(1);

    fixture.componentInstance['applyMasterData']({
      ...masterData,
      plots: [{ id: '13', farm_id: '1', plot_code: 'C2', is_active: true, isDisabled: true }],
    });
    fixture.detectChanges();
    expect(fixture.componentInstance['allChunksDisabled']()).toBe(true);
    expect(fixture.nativeElement.textContent).toContain('All chunks are disabled');
  });
});
