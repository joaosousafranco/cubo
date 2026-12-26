import type { RepeatView } from '@cubo/contract/contract/OfficeSnapshot';

import { aRule, aSnapshot, aTask } from '../../../test/fixtures';
import { Repeats } from './Repeats';

const repeatModel = new Repeats();

const NOW = Date.parse('2026-12-11T10:00:00.000Z');
const REPEAT: RepeatView = { instruction: 'Check', everySeconds: 600, paused: false, runs: 1 };

describe('Repeats', () => {
  it.each([
    ['no repeat', aTask({ status: 'idle' }), undefined],
    ['a closed task', aTask({ status: 'closed', repeat: REPEAT }), undefined],
    [
      'a paused repeat',
      aTask({ status: 'idle', repeat: { ...REPEAT, paused: true } }),
      { kind: 'paused' },
    ],
    ['an approval', aTask({ status: 'waiting', repeat: REPEAT }), { kind: 'waitingForYou' }],
    ['a failed task', aTask({ status: 'failed', repeat: REPEAT }), { kind: 'waitingForYou' }],
    [
      'a question',
      aTask({
        status: 'idle',
        repeat: { ...REPEAT, nextRunAt: '2026-12-11T10:01:00.000Z' },
        needsReply: [{ text: 'Which?', options: [] }],
      }),
      { kind: 'waitingForYou' },
    ],
    [
      'a turn',
      aTask({ status: 'working', repeat: { ...REPEAT, nextRunAt: '2026-12-11T09:00:00.000Z' } }),
      { kind: 'running' },
    ],
    ['a starting turn', aTask({ status: 'starting', repeat: REPEAT }), { kind: 'running' }],
    ['no next run yet', aTask({ status: 'idle', repeat: REPEAT }), { kind: 'running' }],
    [
      'a run 95 s away',
      aTask({ status: 'idle', repeat: { ...REPEAT, nextRunAt: '2026-12-11T10:01:34.200Z' } }),
      { kind: 'next', seconds: 95 },
    ],
    [
      'a run past due',
      aTask({ status: 'stopped', repeat: { ...REPEAT, nextRunAt: '2026-12-11T09:59:00.000Z' } }),
      { kind: 'next', seconds: 0 },
    ],
  ])('says where %s stands', (_, task, phase) => {
    // Act
    const result = repeatModel.repeatPhase(task, NOW);

    // Assert
    expect(result).toEqual(phase);
  });

  it('keeps a repeat only while its task is open, and runs one now only between turns', () => {
    // Act
    const repeats = [
      repeatModel.openRepeat(aTask({ status: 'idle', repeat: REPEAT })),
      repeatModel.openRepeat(aTask({ status: 'closed', repeat: REPEAT })),
    ];
    const runnable = (['idle', 'stopped', 'working', 'waiting'] as const).map((status) =>
      repeatModel.canRunNow(aTask({ status })),
    );

    // Assert
    expect({ repeats, runnable }).toEqual({
      repeats: [REPEAT, undefined],
      runnable: [true, true, false, false],
    });
  });

  it.each([
    [0, '0:00'],
    [95, '1:35'],
    [3725, '1:02:05'],
    [-4, '0:00'],
  ])('writes %i seconds as %s', (seconds, text) => {
    // Act
    const written = repeatModel.clockText(seconds);

    // Assert
    expect(written).toBe(text);
  });

  it('reads a scheduled run’s message, and nothing else', () => {
    // Act
    const run = repeatModel.scheduledRun(
      '[Scheduled run 12] Check the inbox\n\nThe check printed: x',
    );
    const other = repeatModel.scheduledRun('Check the inbox');

    // Assert
    expect({ run, other }).toEqual({
      run: { number: 12, instruction: 'Check the inbox\n\nThe check printed: x', event: false },
      other: undefined,
    });
  });

  it('reads an event round’s message: its number and instruction, never the event data', () => {
    // Act
    const withData = repeatModel.scheduledRun(
      '[Event run 3] Triage it\n\n<<<EVENT DATA abc>>>\nsecret-ish\n<<<END EVENT DATA abc>>>',
    );
    const bare = repeatModel.scheduledRun('[Event run 4] Triage it');

    // Assert
    expect({ withData, bare }).toEqual({
      withData: { number: 3, instruction: 'Triage it', event: true },
      bare: { number: 4, instruction: 'Triage it', event: true },
    });
  });

  it('lists the floor’s automations by title: open tasks that repeat, given by the user', () => {
    // Arrange
    const snapshot = aSnapshot({
      tasks: [
        aTask({ id: 'b', title: 'Watch the build', repeat: REPEAT }),
        aTask({ id: 'a', title: 'Answer issues', repeat: REPEAT }),
        aTask({ id: 'plain' }),
        aTask({ id: 'sub', parentTaskId: 'a', repeat: REPEAT }),
        aTask({ id: 'closed', status: 'closed', repeat: REPEAT }),
        aTask({ id: 'away', floorId: 'floor-2', repeat: REPEAT }),
      ],
    });

    // Act
    const automations = repeatModel.automationsOn(snapshot, 'floor-1');

    // Assert
    expect(automations.map((task) => task.id)).toEqual(['a', 'b']);
  });

  it('offers the checks of the floor’s rules that are switched on', () => {
    // Arrange
    const snapshot = aSnapshot({
      rules: [
        aRule({ id: 'everywhere', kind: 'check' }),
        aRule({ id: 'here', kind: 'check', floorId: 'floor-1' }),
        aRule({ id: 'there', kind: 'check', floorId: 'floor-2' }),
        aRule({ id: 'off', kind: 'check', off: true }),
        aRule({ id: 'said', kind: 'instruction' }),
      ],
    });

    // Act
    const checks = repeatModel.floorChecks(snapshot, 'floor-1');

    // Assert
    expect(checks.map((rule) => rule.id)).toEqual(['everywhere', 'here']);
  });

  it('counts the checks the office runs on a task’s packet: on, not suggested, for its floor and its agent type', () => {
    // Arrange
    const snapshot = aSnapshot({
      rules: [
        aRule({ id: 'everywhere', kind: 'check' }),
        aRule({ id: 'here', kind: 'check', floorId: 'floor-1' }),
        aRule({ id: 'there', kind: 'check', floorId: 'floor-2' }),
        aRule({ id: 'off', kind: 'check', off: true }),
        aRule({ id: 'suggested', kind: 'check', suggested: true }),
        aRule({ id: 'mine', kind: 'check', agentTypeId: 'engineer' }),
        aRule({ id: 'theirs', kind: 'check', agentTypeId: 'analyst' }),
        aRule({ id: 'said', kind: 'instruction' }),
      ],
    });

    // Act
    const known = repeatModel.checksThatRun(snapshot, 'floor-1', 'engineer');
    const unknown = repeatModel.checksThatRun(snapshot, 'floor-1', undefined);

    // Assert
    expect({
      known: known.map((rule) => rule.id),
      unknown: unknown.map((rule) => rule.id),
    }).toEqual({ known: ['everywhere', 'here', 'mine'], unknown: ['everywhere', 'here'] });
  });

  it('takes the median tokens of the rounds that did work', () => {
    // Arrange
    const round = (tokens?: number) => ({
      at: '2026-12-11T10:00:00.000Z',
      outcome: 'worked' as const,
      tokens,
    });

    // Act
    const medians = [
      repeatModel.roundTokens(REPEAT),
      repeatModel.roundTokens({ ...REPEAT, rounds: [round(), { at: 'x', outcome: 'quiet' }] }),
      repeatModel.roundTokens({ ...REPEAT, rounds: [round(300), round(100), round(200)] }),
      repeatModel.roundTokens({ ...REPEAT, rounds: [round(100), round(201)] }),
    ];

    // Assert
    expect(medians).toEqual([undefined, undefined, 200, 151]);
  });

  it('reads a time of day as minutes after midnight', () => {
    // Act
    const read = ['09:30', '0:05', '24:00', '10:60', 'noon'].map((value) =>
      repeatModel.minutesOf(value),
    );

    // Assert
    expect(read).toEqual([570, 5, undefined, undefined, undefined]);
  });
});
