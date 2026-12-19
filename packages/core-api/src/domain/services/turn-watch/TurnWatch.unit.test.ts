import { aTask } from '../../../../test/builders';
import { FixedClock, TEST_NOW } from '../../../../test/TestSystem';
import { MAX_STALL_CARRY_ONS, STALL_MS, TurnWatch } from './TurnWatch';

const later = (ms: number) => new Date(Date.parse(TEST_NOW) + ms).toISOString();
const idle = () => false;

function setup() {
  const clock = new FixedClock();
  return { clock, watch: new TurnWatch(clock) };
}

describe('TurnWatch', () => {
  describe('happy path', () => {
    it('calls a working turn stalled once its agent was silent long enough, with nothing running', () => {
      // Arrange
      const { clock, watch } = setup();
      watch.started('task-1');
      watch.started('task-2');
      watch.heard('task-1', { type: 'tool', toolCallId: 'call-1', status: 'pending' });
      clock.set(later(1));
      watch.heard('task-2', { type: 'message', role: 'agent', text: 'On it' });
      clock.set(later(STALL_MS));
      const tasks = [
        aTask({ id: 'task-1', status: 'working' }),
        aTask({ id: 'task-2', status: 'working' }),
      ];

      // Act
      const stalled = watch.stalled(tasks, idle);

      // Assert
      expect(stalled).toEqual(['task-1']);
    });

    it('leaves out tasks not working, turns not watched and turns with a tool call in progress', () => {
      // Arrange
      const { clock, watch } = setup();
      watch.heard('unwatched', { type: 'message', role: 'agent', text: 'Hello' });
      watch.started('waiting');
      watch.started('tool');
      watch.heard('tool', { type: 'tool', toolCallId: 'call-1', status: 'in_progress' });
      watch.heard('tool', { type: 'tool', toolCallId: 'call-2', status: 'in_progress' });
      watch.heard('tool', { type: 'tool', toolCallId: 'call-2', status: 'failed' });
      watch.started('ended');
      watch.ended('ended');
      clock.set(later(STALL_MS * 2));
      const tasks = ['unwatched', 'waiting', 'tool', 'ended'].map((id) =>
        aTask({ id, status: id === 'waiting' ? 'waiting' : 'working' }),
      );

      // Act
      const stalled = watch.stalled(tasks, idle);

      // Assert
      expect(stalled).toEqual([]);
    });

    it('carries a stalled task on a few times in a row, then stops it, until a turn settles', () => {
      // Arrange
      const { watch } = setup();
      watch.started('task-1');

      // Act
      const actions = Array.from({ length: MAX_STALL_CARRY_ONS + 1 }, () =>
        watch.stallSeen('task-1'),
      );
      watch.settled('task-1');
      actions.push(watch.stallSeen('task-1'));

      // Assert
      expect(actions).toEqual([
        ...Array.from({ length: MAX_STALL_CARRY_ONS }, () => 'carry-on'),
        'stop',
        'carry-on',
      ]);
    });
  });
});
