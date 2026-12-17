import { ReportRow } from '../../../shared/models/report.models';
import {
  fertilizerNamesForPdf,
  groupDailyReportRows,
  groupFertilizerLogsByDate,
} from './report.models';

describe('fertilizerNamesForPdf', () => {
  it('outputs fertilizer names without their units', () => {
    const result = fertilizerNamesForPdf([
      { name: 'Magnesium', unit: 'kg', isNoFertilizer: false },
      { name: 'Potassium', unit: 'bag', isNoFertilizer: false },
      { name: 'Carbi', unit: 'litre', isNoFertilizer: false },
      { name: 'No Fertilizer', unit: 'kg', isNoFertilizer: true },
    ], (name) => name);

    expect(result).toBe('Magnesium\nPotassium\nCarbi\nNo Fertilizer');
  });
});

describe('groupDailyReportRows', () => {
  const row = (overrides: Partial<ReportRow>): ReportRow => ({
    id: 'entry-1',
    entry_date: '2026-11-30',
    chunk_code: 'c1',
    fertilizer_name: 'Potassium',
    unit: 'kg',
    entered_by: 'Vipin',
    ...overrides,
  });

  it('groups entries by date and chunk and keeps fertilizer types together', () => {
    const result = groupDailyReportRows([
      row({}),
      row({ id: 'entry-2', fertilizer_name: 'Magnesium' }),
      row({ id: 'entry-3', chunk_code: 'c2' }),
      row({ id: 'entry-4', entry_date: '2026-12-01' }),
    ]);

    expect(result).toHaveLength(3);
    expect(result[0].fertilizers).toEqual([
      { name: 'Potassium', unit: 'kg', isNoFertilizer: false },
      { name: 'Magnesium', unit: 'kg', isNoFertilizer: false },
    ]);
  });

  it('deduplicates repeated fertilizer names and preserves distinct units', () => {
    const result = groupDailyReportRows([
      row({}),
      row({
        id: 'entry-2',
        chunk_code: 'C1',
        fertilizer_name: ' potassium ',
        entered_by: ' vipin ',
      }),
      row({ id: 'entry-3', fertilizer_name: 'Potassium', unit: 'liter' }),
    ]);

    expect(result).toHaveLength(1);
    expect(result[0].fertilizers).toEqual([
      { name: 'Potassium', unit: 'kg', isNoFertilizer: false },
      { name: 'Potassium', unit: 'liter', isNoFertilizer: false },
    ]);
    expect(result[0].entered_by).toEqual(['Vipin']);
  });
});

describe('groupFertilizerLogsByDate', () => {
  const row = (overrides: Partial<ReportRow>): ReportRow => ({
    id: 'entry-1',
    entry_date: '2026-11-30',
    chunk_code: 'c1',
    fertilizer_name: 'Potassium',
    unit: 'kg',
    entered_by: 'Vipin',
    ...overrides,
  });

  it('groups chunk entries under formatted dates in newest-first order', () => {
    const groupedRows = groupDailyReportRows([
      row({ id: 'older-c1' }),
      row({ id: 'older-c3', chunk_code: 'c3' }),
      row({ id: 'newer', entry_date: '2026-12-01', chunk_code: 'c6' }),
    ]);

    const result = groupFertilizerLogsByDate(groupedRows);

    expect(result.map((group) => group.dateLabel)).toEqual(['01 Dec 2026', '30 Nov 2026']);
    expect(result[1].entries.map((entry) => entry.chunkName)).toEqual(['c1', 'c3']);
    expect(result[1].entries[0].enteredBy).toEqual(['Vipin']);
  });
});
