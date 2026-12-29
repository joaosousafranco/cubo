import type { TaskPlaybook } from '@cubo/contract/kernel/Playbooks';
import { TaskStates } from '@cubo/contract/kernel/TaskStates';

import {
  aFloor,
  aNotice,
  aRule,
  aSnapshot,
  aTask,
  aToolProposal,
  aUsageReport,
} from '../../../test/fixtures';
import { Attention } from './Attention';
import { CatchUpReport } from './CatchUpReport';
import { OfficeSelectors } from './OfficeSelectors';
import { Repeats } from './Repeats';
import { Review } from './Review';
import { SentenceRules } from './SentenceRules';

const catchUpReport = new CatchUpReport(
  new Attention(
    new OfficeSelectors(new TaskStates()),
    new Review(new TaskStates()),
    new SentenceRules(new OfficeSelectors(new TaskStates())),
  ),
  new Repeats(),
  new Review(new TaskStates()),
);

const NOW = Date.parse('2026-12-11T10:00:00.000Z');
const SINCE = Date.parse('2026-12-11T06:00:00.000Z');
const BEFORE = '2026-12-11T05:00:00.000Z';
const AFTER = '2026-12-11T07:00:00.000Z';

const PLAYBOOK: TaskPlaybook = {
  playbookId: 'bug-fix',
  title: 'Bug fix',
  steps: [{ title: 'Approve', who: { kind: 'you' }, instructions: '' }],
  step: 0,
  sentBack: 0,
  maxSendBacks: 1,
  state: 'yourStep',
  done: [],
  touches: 0,
};

const REQUEST = {
  id: 'p',
  digest: JSON.stringify(['Run npm test', 0, '']),
  title: 'Run npm test',
  options: [],
  requestedAt: AFTER,
};
const REPEAT = { instruction: 'Look', everySeconds: 600, paused: false, runs: 3 };

describe('CatchUpReport', () => {
  it.each([
    ['the last four hours', 'hours', null, NOW - 4 * 3600_000],
    ['the last day', 'day', AFTER, NOW - 24 * 3600_000],
    ['since you left', 'left', BEFORE, Date.parse(BEFORE)],
    ['a day back when you never left', 'left', null, NOW - 24 * 3600_000],
    ['a day back when the leaving cannot be read', 'left', 'soon', NOW - 24 * 3600_000],
    [
      'a day back when you left in the future',
      'left',
      '2027-01-01T00:00:00.000Z',
      NOW - 24 * 3600_000,
    ],
  ] as const)('looks back over %s', (_, range, leftAt, expected) => {
    // Act
    const since = catchUpReport.sinceOf(range, NOW, leftAt);

    // Assert
    expect(since).toBe(expected);
  });

  it('lists a waiting tool proposal under its own floor only', () => {
    // Arrange
    const here = aToolProposal({ id: 'here', floorId: 'floor-1' });
    const snapshot = aSnapshot({
      toolProposals: [here, aToolProposal({ id: 'there', floorId: 'floor-2' })],
    });

    // Act
    const { waiting } = catchUpReport.catchUp(snapshot, SINCE, 'floor-1');

    // Assert
    expect(waiting).toEqual([
      {
        kind: 'decision',
        decision: { kind: 'tool', key: 'tool:here', proposal: here, since: here.createdAt },
      },
    ]);
  });

  it('says what waits for you now, what ended, the automations’ rounds and what went wrong since then', () => {
    // Arrange
    const snapshot = aSnapshot({
      floors: [aFloor(), aFloor({ id: 'floor-2', name: 'finance' })],
      tasks: [
        aTask({ id: 'asks', status: 'waiting', pendingPermission: REQUEST }),
        aTask({ id: 'question', status: 'idle', needsReply: [{ text: 'Which?', options: [] }] }),
        aTask({
          id: 'packet',
          status: 'idle',
          review: { since: AFTER, summary: 'Done', checks: [] },
        }),
        aTask({ id: 'step', status: 'idle', playbook: PLAYBOOK }),
        aTask({ id: 'stuck', status: 'idle', playbook: { ...PLAYBOOK, state: 'blocked' } }),
        aTask({ id: 'running', status: 'working', playbook: { ...PLAYBOOK, state: 'running' } }),
        aTask({ id: 'shipped', status: 'closed', outcome: 'delivered', closedAt: AFTER }),
        aTask({
          id: 'kept',
          status: 'closed',
          outcome: 'kept',
          updatedAt: '2026-12-11T08:00:00.000Z',
        }),
        aTask({ id: 'old', status: 'closed', outcome: 'dropped', closedAt: BEFORE }),
        aTask({ id: 'broke', status: 'failed', updatedAt: AFTER }),
        aTask({ id: 'broke-before', status: 'failed', updatedAt: BEFORE }),
        aTask({
          id: 'loop',
          status: 'idle',
          repeat: {
            ...REPEAT,
            rounds: [
              { at: BEFORE, outcome: 'worked', tokens: 900 },
              { at: AFTER, outcome: 'worked', tokens: 400 },
              { at: AFTER, outcome: 'worked' },
              { at: AFTER, outcome: 'quiet' },
              { at: AFTER, outcome: 'missed' },
            ],
          },
        }),
        aTask({ id: 'new-loop', status: 'idle', repeat: REPEAT }),
        aTask({
          id: 'quiet-loop',
          status: 'idle',
          repeat: { ...REPEAT, rounds: [{ at: BEFORE, outcome: 'quiet' }] },
        }),
        aTask({
          id: 'elsewhere',
          floorId: 'floor-2',
          status: 'closed',
          outcome: 'delivered',
          closedAt: AFTER,
        }),
      ],
      rules: [aRule({ id: 'proposed', suggested: true })],
      notices: [
        aNotice({ kind: 'health', event: 'recovered', count: 2 }, { id: 'restart', at: AFTER }),
        aNotice({ kind: 'health', event: 'recovered', count: 1 }, { id: 'earlier', at: BEFORE }),
        aNotice(undefined, { at: AFTER }),
      ],
    });

    // Act
    const caught = catchUpReport.catchUp(snapshot, SINCE);

    // Assert
    expect({
      waiting: caught.waiting.map((item) =>
        item.kind === 'decision'
          ? [item.decision.kind, item.decision.key]
          : [item.kind, item.task.id],
      ),
      ended: caught.ended.map((task) => task.id),
      loops: caught.loops.map((loop) => [
        loop.task.id,
        loop.worked,
        loop.quiet,
        loop.missed,
        loop.tokens,
      ]),
      problems: caught.problems.map((problem) =>
        problem.kind === 'failed' ? problem.task.id : problem.notice.id,
      ),
    }).toEqual({
      waiting: [
        ['question', 'question:question'],
        ['rule', 'rule:proposed'],
        ['permission', 'permission:["Run npm test",0,""]'],
        ['packet', 'packet'],
        ['playbook', 'step'],
        ['playbook', 'stuck'],
      ],
      ended: ['kept', 'shipped', 'elsewhere'],
      loops: [['loop', 2, 1, 1, 400]],
      problems: ['broke', 'restart'],
    });
  });

  it('narrows to one floor, keeping the rules for every floor and the office’s restarts', () => {
    // Arrange
    const snapshot = aSnapshot({
      floors: [aFloor(), aFloor({ id: 'floor-2', name: 'finance' })],
      tasks: [
        aTask({ id: 'asks-here', status: 'waiting', pendingPermission: REQUEST }),
        aTask({
          id: 'asks-there',
          floorId: 'floor-2',
          status: 'waiting',
          pendingPermission: { ...REQUEST, title: 'x' },
        }),
        aTask({
          id: 'question-there',
          floorId: 'floor-2',
          status: 'idle',
          needsReply: [{ text: '?', options: [] }],
        }),
        aTask({
          id: 'packet-there',
          floorId: 'floor-2',
          status: 'idle',
          review: { since: AFTER, summary: 'Done', checks: [] },
        }),
        aTask({ id: 'step-there', floorId: 'floor-2', status: 'idle', playbook: PLAYBOOK }),
        aTask({
          id: 'loop-there',
          floorId: 'floor-2',
          status: 'idle',
          repeat: { ...REPEAT, rounds: [] },
        }),
      ],
      rules: [
        aRule({ id: 'everywhere', suggested: true }),
        aRule({ id: 'there', floorId: 'floor-2', suggested: true }),
        aRule({ id: 'here', floorId: 'floor-1', suggested: true }),
      ],
      notices: [
        aNotice({ kind: 'health', event: 'recovered', count: 2 }, { id: 'restart', at: AFTER }),
      ],
    });

    // Act
    const caught = catchUpReport.catchUp(snapshot, SINCE, 'floor-1');

    // Assert
    expect({
      waiting: caught.waiting.map((item) =>
        item.kind === 'decision' ? item.decision.key : item.task.id,
      ),
      loops: caught.loops,
      problems: caught.problems.length,
    }).toEqual({
      waiting: ['rule:everywhere', 'rule:here', 'permission:["Run npm test",0,""]'],
      loops: [],
      problems: 1,
    });
  });

  it('adds up the tokens of the days since then, beside what a day usually takes', () => {
    // Arrange
    const report = aUsageReport({
      history: [
        { start: '2026-12-09', tokens: 5000 },
        { start: '2026-12-10', tokens: 1200 },
        { start: '2026-12-11', tokens: 800 },
      ],
      average: 1500,
    });

    // Act
    const tokens = catchUpReport.tokensSince(report, new Date(2026, 11, 10, 18).getTime());

    // Assert
    expect(tokens).toEqual({ tokens: 2000, usual: 1500 });
  });
});
