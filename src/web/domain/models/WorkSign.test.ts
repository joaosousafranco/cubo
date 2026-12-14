import type { TaskView } from '#shared/contract/OfficeSnapshot';

import { aPerson, aSnapshot, aTask } from '../../test/fixtures';
import { SIGN_STATES, signKindOf, signStateOf, WORK_POSES, workSign } from './WorkSign';

const ADA = aPerson();

const signWith = (tasks: TaskView[]) => workSign(aSnapshot({ staff: [ADA], tasks }), ADA);

describe('WorkSign', () => {
  it('lists every state and every pose seen at work once', () => {
    // Act
    const lists = { states: SIGN_STATES, poses: WORK_POSES };

    // Assert
    expect(lists).toEqual({
      states: ['work', 'hand', 'done', 'failed', 'quiet', 'free'],
      poses: ['typing', 'reading', 'running', 'browsing'],
    });
  });

  it('reads a state from a name card, and no task without one', () => {
    // Act
    const states = [signStateOf({ tone: 'hand', title: 'Fix VAT' }), signStateOf(undefined)];

    // Assert
    expect(states).toEqual(['hand', 'free']);
  });

  it.each([
    ['work', 'typing', 'typing'],
    ['work', 'browsing', 'browsing'],
    ['work', 'thinking', 'work'],
    ['work', undefined, 'work'],
    ['work', 'waiting', 'work'],
    ['hand', 'waiting', 'hand'],
    ['done', 'waiting', 'done'],
    ['free', undefined, 'free'],
  ] as const)('shows %s while %s as %s', (state, pose, kind) => {
    // Act
    const shown = signKindOf(state, pose);

    // Assert
    expect(shown).toBe(kind);
  });

  it.each([
    [
      'what someone at work does',
      [aTask({ status: 'working', doing: 'reading' })],
      {
        kind: 'reading',
        state: 'work',
        pose: 'reading',
      },
    ],
    ['plain work while thinking', [aTask({ status: 'starting' })], { kind: 'work', state: 'work', pose: 'thinking' }],
    ['a raised hand while waiting on the user', [aTask({ status: 'waiting' })], { kind: 'hand', state: 'hand' }],
    ['a tick once done', [aTask({ status: 'idle' })], { kind: 'done', state: 'done' }],
    ['a cross on failure', [aTask({ status: 'failed' })], { kind: 'failed', state: 'failed' }],
    ['a pause while queued', [aTask({ status: 'queued' })], { kind: 'quiet', state: 'quiet' }],
    ['a cup without a task', [], { kind: 'free', state: 'free' }],
  ] as const)('signs %s', (_case, tasks, sign) => {
    // Act
    const shown = signWith([...tasks]);

    // Assert
    expect(shown).toEqual(sign);
  });
});
