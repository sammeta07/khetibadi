import { SmartTitleCasePipe } from './smart-title-case.pipe';

describe('SmartTitleCasePipe', () => {
  const pipe = new SmartTitleCasePipe();

  it('formats proper names, chunk codes, and notes for display', () => {
    expect(pipe.transform('harita valley')).toBe('Harita Valley');
    expect(pipe.transform('c12', 'uppercase')).toBe('C12');
    expect(pipe.transform('bagging, cleaning', 'sentence')).toBe('Bagging, cleaning');
  });
});
