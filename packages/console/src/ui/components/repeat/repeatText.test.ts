import type { RepeatView } from '@cubo/contract/contract/OfficeSnapshot';

import { aTask } from '../../../../test/fixtures';
import { Repeats } from '../../../domain/models/Repeats';
import i18n from '../../i18n/i18n';
import { everyText, repeatStatusText } from './repeatText';

const t = i18n.getFixedT('en');
const REPEATS = new Repeats();
const NOW = Date.parse('2026-12-11T10:00:00.000Z');
const REPEAT: RepeatView = { instruction: 'Check', everySeconds: 600, paused: false, runs: 1 };

describe('repeatText', () => {
  it.each([
    [30, '30 seconds'],
    [60, 'minute'],
    [600, '10 minutes'],
    [3600, 'hour'],
    [5400, '1.5 hours'],
    [86_400, 'day'],
  ])('says every %i seconds as "%s"', (seconds, text) => {
    // Act
    const said = everyText(seconds, t);

    // Assert
    expect(said).toBe(text);
  });

  it('says where the repeat stands', () => {
    // Arrange
    const tasks = [
      aTask({ status: 'idle', repeat: { ...REPEAT, nextRunAt: '2026-12-11T10:01:35.000Z' } }),
      aTask({ status: 'idle', repeat: { ...REPEAT, nextRunAt: '2026-12-11T09:00:00.000Z' } }),
      aTask({ status: 'working', repeat: REPEAT }),
      aTask({ status: 'idle', repeat: { ...REPEAT, paused: true } }),
      aTask({ status: 'waiting', repeat: REPEAT }),
      aTask({ status: 'idle' }),
    ];

    // Act
    const said = tasks.map((task) => repeatStatusText(REPEATS, task, NOW, t));

    // Assert
    expect(said).toEqual([
      'next round in 1:35',
      'next round starting',
      'round running',
      'repeat paused',
      'next round after you',
      undefined,
    ]);
  });
});
