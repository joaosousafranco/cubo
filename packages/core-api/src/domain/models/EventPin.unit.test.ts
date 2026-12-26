import { EventPin } from './EventPin';
import type { Task } from './Task';
import type { TaskRepeat } from './TaskRepeat';

const pin = new EventPin();

const REPEAT: TaskRepeat = {
  instruction: 'Watch',
  everySeconds: 600,
  paused: false,
  runs: 0,
  quietRuns: 0,
};
const ON_EVENT = { sourceId: 's1', types: ['issue.opened'] };

type Linked = Pick<Task, 'repeat' | 'parentTaskId' | 'startedFrom' | 'eventRound'>;
const lookup = (tasks: Record<string, Linked>) => (id: string) => tasks[id];

describe('EventPin', () => {
  it('holds an automation with an event trigger to careful mode', () => {
    // Arrange
    const task = { repeat: { ...REPEAT, onEvent: ON_EVENT } };

    // Act
    const state = pin.stateOf(task, lookup({}));

    // Assert
    expect(state).toBe('careful');
  });

  it.each([
    ['no repeat', {}],
    ['a schedule alone', { repeat: REPEAT }],
  ])('leaves a task with %s free', (_name, task) => {
    // Arrange & Act
    const state = pin.stateOf(task, lookup({}));

    // Assert
    expect(state).toBe('free');
  });

  it('holds a sub-task and a started task of such an automation, for as long as they live', () => {
    // Arrange
    const tasks = {
      automation: { repeat: { ...REPEAT, onEvent: ON_EVENT } },
      sub: { parentTaskId: 'automation' },
      started: { startedFrom: 'sub' },
    };

    // Act
    const states = [
      pin.stateOf(tasks.sub, lookup(tasks)),
      pin.stateOf(tasks.started, lookup(tasks)),
    ];

    // Assert
    expect(states).toEqual(['careful', 'careful']);
  });

  it('holds a task, and a sub-task of it, through the round under way once its repeat is gone', () => {
    // Arrange
    const tasks = { round: { eventRound: true as const }, sub: { parentTaskId: 'round' } };

    // Act
    const states = [pin.stateOf(tasks.round, lookup(tasks)), pin.stateOf(tasks.sub, lookup(tasks))];

    // Assert
    expect(states).toEqual(['careful', 'careful']);
  });

  it('holds a running sub-task through its own mark after the task it came from stopped', () => {
    // Arrange
    const tasks = {
      stopped: {},
      sub: { parentTaskId: 'stopped', eventRound: true as const },
      started: { startedFrom: 'stopped', eventRound: true as const },
    };

    // Act
    const states = [
      pin.stateOf(tasks.sub, lookup(tasks)),
      pin.stateOf(tasks.started, lookup(tasks)),
    ];

    // Assert
    expect(states).toEqual(['careful', 'careful']);
  });

  it('lifts the pin when the trigger is removed', () => {
    // Arrange
    const tasks = { automation: { repeat: REPEAT }, sub: { parentTaskId: 'automation' } };

    // Act
    const state = pin.stateOf(tasks.sub, lookup(tasks));

    // Assert
    expect(state).toBe('free');
  });

  it('leaves a sub-task of a plain task free', () => {
    // Arrange
    const tasks = { plain: {}, sub: { parentTaskId: 'plain' } };

    // Act
    const state = pin.stateOf(tasks.sub, lookup(tasks));

    // Assert
    expect(state).toBe('free');
  });

  it('cannot tell when a task it came from is gone', () => {
    // Arrange
    const task = { parentTaskId: 'gone' };

    // Act
    const state = pin.stateOf(task, lookup({}));

    // Assert
    expect(state).toBe('unreadable');
  });

  it('cannot tell when the tasks it came from loop', () => {
    // Arrange
    const tasks = { a: { parentTaskId: 'b' }, b: { parentTaskId: 'a' } };

    // Act
    const state = pin.stateOf(tasks.a, lookup(tasks));

    // Assert
    expect(state).toBe('unreadable');
  });
});
