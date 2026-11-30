import { ReportRow } from '../../shared/models/domain.models';
import { groupDailyReportRows } from './report.models';

describe('groupDailyReportRows', () => {
  const row = (overrides: Partial<ReportRow>): ReportRow => ({
    id: 'entry-1',
    entry_date: '2026-11-30',
    chunk_code: 'c1',
    fertilizer_name: 'Potassium',
    quantity: 2,
    unit: 'kg',
    entered_by: 'Vipin',
    ...overrides,
  });

  it('groups entries by date and chunk and keeps fertilizer quantities together', () => {
    const result = groupDailyReportRows([
      row({}),
      row({ id: 'entry-2', fertilizer_name: 'Magnesium', quantity: 1 }),
      row({ id: 'entry-3', chunk_code: 'c2' }),
      row({ id: 'entry-4', entry_date: '2026-12-01' }),
    ]);

    expect(result).toHaveLength(3);
    expect(result[0].fertilizers).toEqual([
      { name: 'Potassium', quantity: 2, unit: 'kg', isNoFertilizer: false },
      { name: 'Magnesium', quantity: 1, unit: 'kg', isNoFertilizer: false },
    ]);
  });

  it('sums repeated fertilizer quantities and deduplicates repeated names', () => {
    const result = groupDailyReportRows([
      row({}),
      row({
        id: 'entry-2',
        chunk_code: 'C1',
        fertilizer_name: ' potassium ',
        quantity: 3,
        entered_by: ' vipin ',
      }),
    ]);

    expect(result).toHaveLength(1);
    expect(result[0].fertilizers).toEqual([
      { name: 'Potassium', quantity: 5, unit: 'kg', isNoFertilizer: false },
    ]);
    expect(result[0].entered_by).toEqual(['Vipin']);
  });
});
