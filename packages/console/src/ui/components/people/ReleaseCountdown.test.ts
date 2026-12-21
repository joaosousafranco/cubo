import { TaskStates } from '@cubo/contract/kernel/TaskStates';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import i18n from '../../i18n/i18n';
import { formatHours, leavesIn } from './ReleaseCountdown';

const SELECTORS = new OfficeSelectors(new TaskStates());

const t = i18n.getFixedT('en');

describe('ReleaseCountdown', () => {
  it('reads hours up to two days, then days', () => {
    // Act
    const read = [formatHours(1, t), formatHours(47, t), formatHours(48, t), formatHours(61, t)];

    // Assert
    expect(read).toEqual(['1 h', '47 h', '2 days', '3 days']);
  });

  it('says when a person without work leaves, and nothing for someone who stays', () => {
    // Arrange
    const now = Date.parse('2026-12-11T10:00:00.000Z');

    // Act
    const read = {
      leaves: leavesIn(SELECTORS, '2026-12-12T04:00:00.000Z', t, now),
      stays: leavesIn(SELECTORS, undefined, t, now),
    };

    // Assert
    expect(read).toEqual({ leaves: '18 h', stays: undefined });
  });

  it('counts from now by default', () => {
    // Act
    const read = leavesIn(SELECTORS, new Date(Date.now() + 5 * 60 * 60 * 1000).toISOString(), t);

    // Assert
    expect(read).toBe('5 h');
  });
});
