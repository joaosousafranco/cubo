import { testOffice } from '../../../../test/TestOffice';
import { UsageQueries } from './UsageQueries';

describe('UsageQueries', () => {
  it('falls back to this week when the query is not an object', () => {
    // Arrange
    const office = testOffice();
    const queries = new UsageQueries(office.usage, office.journal, office.slotWatch);

    // Act
    const report = queries.report('nonsense');

    // Assert
    expect({ period: report.period, slots: queries.slots().slots }).toEqual({
      period: 'week',
      slots: 4,
    });
  });

  it('reads the period the query asks for', () => {
    // Arrange
    const office = testOffice();
    const queries = new UsageQueries(office.usage, office.journal, office.slotWatch);

    // Act
    const report = queries.report({ period: 'month' });

    // Assert
    expect(report.period).toBe('month');
  });
});
