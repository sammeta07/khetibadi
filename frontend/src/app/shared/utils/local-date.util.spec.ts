import { formatDateForDisplay } from './local-date.util';

describe('formatDateForDisplay', () => {
  it('formats date-only values as dd MMM yyyy without timezone shifts', () => {
    expect(formatDateForDisplay('2026-11-30')).toBe('30 Nov 2026');
  });

  it('returns null for an empty date and preserves invalid input', () => {
    expect(formatDateForDisplay(null)).toBeNull();
    expect(formatDateForDisplay('not-a-date')).toBe('not-a-date');
    expect(formatDateForDisplay('2026-02-31')).toBe('2026-02-31');
  });
});
