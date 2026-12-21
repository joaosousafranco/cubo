import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { TaskStates } from '@cubo/contract/kernel/TaskStates';

import { aPerson, aSnapshot, aTask } from '../../../test/fixtures';
import { LivingFloor } from './LivingFloor';
import { NameCards } from './NameCards';
import { OfficeSelectors } from './OfficeSelectors';
import { TaskTree } from './TaskTree';
import { SIGN_STATES, WORK_POSES } from './WorkSign';
import { WorkSigns } from './WorkSigns';

const workSigns = new WorkSigns(
  new LivingFloor(new OfficeSelectors(new TaskStates())),
  new NameCards(
    new OfficeSelectors(new TaskStates()),
    new TaskTree(new OfficeSelectors(new TaskStates())),
  ),
);

const ADA = aPerson();

const signWith = (tasks: TaskView[]) => workSigns.workSign(aSnapshot({ staff: [ADA], tasks }), ADA);

describe('WorkSigns', () => {
  it('lists every state and every pose seen at work once', () => {
    // Act
    const lists = { states: SIGN_STATES, poses: WORK_POSES };

    // Assert
    expect(lists).toEqual({
      states: [
        'needsYou',
        'failed',
        'readyForReview',
        'working',
        'queued',
        'delivered',
        'stopped',
        'closed',
        'noTask',
      ],
      poses: ['typing', 'reading', 'running', 'browsing'],
    });
  });

  it('reads a state from a name card, and no task without one', () => {
    // Act
    const states = [
      workSigns.signStateOf({ state: 'needsYou', title: 'Fix VAT' }),
      workSigns.signStateOf(undefined),
    ];

    // Assert
    expect(states).toEqual(['needsYou', 'noTask']);
  });

  it.each([
    ['working', 'typing', 'typing'],
    ['working', 'browsing', 'browsing'],
    ['working', 'thinking', 'working'],
    ['working', undefined, 'working'],
    ['working', 'waiting', 'working'],
    ['needsYou', 'waiting', 'needsYou'],
    ['readyForReview', 'waiting', 'readyForReview'],
    ['noTask', undefined, 'noTask'],
  ] as const)('shows %s while %s as %s', (state, pose, kind) => {
    // Act
    const shown = workSigns.signKindOf(state, pose);

    // Assert
    expect(shown).toBe(kind);
  });

  it.each([
    [
      'what someone at work does',
      [aTask({ status: 'working', doing: 'reading' })],
      {
        kind: 'reading',
        state: 'working',
        pose: 'reading',
      },
    ],
    [
      'plain work while thinking',
      [aTask({ status: 'working' })],
      { kind: 'working', state: 'working', pose: 'thinking' },
    ],
    [
      'a raised hand while waiting on the user',
      [aTask({ status: 'waiting' })],
      { kind: 'needsYou', state: 'needsYou' },
    ],
    [
      'an eye on work ready for review',
      [aTask({ status: 'idle', review: { since: '', summary: '', checks: [] } })],
      { kind: 'readyForReview', state: 'readyForReview' },
    ],
    [
      'a tick once their part is delivered',
      [
        aTask({ id: 'main', staffId: 'staff-2', status: 'working' }),
        aTask({ status: 'closed', parentTaskId: 'main', outcome: 'delivered' }),
      ],
      { kind: 'delivered', state: 'delivered' },
    ],
    [
      'a box once their part closed without an ending',
      [
        aTask({ id: 'main', staffId: 'staff-2', status: 'working' }),
        aTask({ status: 'closed', parentTaskId: 'main' }),
      ],
      { kind: 'closed', state: 'closed' },
    ],
    [
      'never a tick for a part closed without an ending',
      [
        aTask({ id: 'main', staffId: 'staff-2', status: 'working' }),
        aTask({ status: 'closed', parentTaskId: 'main', outcome: 'dropped' }),
      ],
      { kind: 'closed', state: 'closed' },
    ],
    ['a pause once stopped', [aTask({ status: 'stopped' })], { kind: 'stopped', state: 'stopped' }],
    ['a cross on failure', [aTask({ status: 'failed' })], { kind: 'failed', state: 'failed' }],
    [
      'an hourglass while queued',
      [aTask({ status: 'queued' })],
      { kind: 'queued', state: 'queued' },
    ],
    ['a cup without a task', [], { kind: 'noTask', state: 'noTask' }],
  ] as const)('signs %s', (_case, tasks, sign) => {
    // Act
    const shown = signWith([...tasks]);

    // Assert
    expect(shown).toEqual(sign);
  });
});
