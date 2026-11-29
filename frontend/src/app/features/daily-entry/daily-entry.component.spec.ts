import { TestBed } from '@angular/core/testing';
import { AuthStateService } from '../../core/auth/auth-state.service';
import { AppUser, FarmMasterData } from '../../shared/models/domain.models';
import { DailyEntryService } from './daily-entry.service';
import { DailyEntryComponent } from './daily-entry.component';

describe('DailyEntryComponent', () => {
  it('saves a no-fertilizer entry and resets the selected plot', async () => {
    const masterData: FarmMasterData = {
      farm: { id: '1', owner_id: '2', farm_name: 'North Farm', location: null },
      plots: [{ id: '12', farm_id: '1', plot_code: 'C1', is_active: true }],
      fertilizers: [{ id: '21', farm_id: '1', name: 'Urea', default_unit: 'kg', is_active: true }],
      workers: [],
    };
    const getFarmMasterData = vi.fn().mockResolvedValue(masterData);
    const saveDailyEntries = vi.fn().mockResolvedValue(true);
    const entryService = { getFarmMasterData, saveDailyEntries };
    const user: AppUser = {
      id: '2',
      name: 'Owner',
      mobile: '+919876543210',
      email: null,
      ownedFarms: [masterData.farm],
      managedFarms: [],
      workerFarms: [],
      farmMemberships: [{ role: 'OWNER', farm: masterData.farm }],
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
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(getFarmMasterData).toHaveBeenCalledTimes(1);
    fixture.componentInstance['plotSelection']['12'].setValue(true);
    await fixture.componentInstance['save']();
    expect(saveDailyEntries).not.toHaveBeenCalled();

    fixture.componentInstance['noFertilizerApplied'].setValue(true);
    await fixture.componentInstance['save']();

    expect(saveDailyEntries).toHaveBeenCalledTimes(1);
    expect(saveDailyEntries.mock.calls[0][0]).toEqual(expect.objectContaining({
      farmId: '1',
      plotIds: ['12'],
      items: [],
    }));
    expect(fixture.componentInstance['plotSelection']['12'].value).toBe(false);
    expect(fixture.componentInstance['noFertilizerApplied'].value).toBe(false);
  });
});
