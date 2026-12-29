import type { AgentActivity } from '@cubo/contract/kernel/AgentActivity';
import type { CompactionSettings } from '@cubo/contract/kernel/Compaction';
import type { TurnTokens } from '@cubo/contract/kernel/Tokens';
import { mock, Ok } from '@jsfsi-core/ts-crossplatform';
import { aHarness } from '../../../../test/builders';
import { FakeAgentRuntime, type FakeAgentSession } from '../../../../test/FakeAgentRuntime';
import { FixedSettings } from '../../../../test/FixedSettings';
import { TestModels } from '../../../../test/TestModels';
import { flush } from '../../../../test/TestOffice';
import { FixedClock, TEST_NOW } from '../../../../test/TestSystem';
import type { Harness } from '../../models/Harness';
import { HarnessUnavailableFailure } from '../../models/HarnessUnavailableFailure';
import { DEFAULT_SETTINGS } from '../../models/OfficeSettings';
import type { PermissionDecision } from '../../models/PermissionPolicy';
import type { AgentSession, AgentSessionListener } from '../../ports/AgentRuntime';
import type { HarnessRuntime } from '../../ports/HarnessRuntime';
import { CompactingRuntime } from './CompactingRuntime';
import { CONTINUE_MESSAGE } from './CompactingSession';

const models = new TestModels();

const BETWEEN_ONLY: CompactionSettings = {
  betweenTurns: { enabled: true, tokens: 150_000 },
  midTurn: { enabled: false, tokens: 200_000 },
};

const PROBED = {
  agentName: 'Agent',
  models: [],
  modes: [],
  authMethods: [],
  supportsResume: true,
  needsSignIn: false,
  commands: [{ name: 'compact' }],
  probedAt: TEST_NOW,
};

const MID_ONLY: CompactionSettings = {
  betweenTurns: { enabled: false, tokens: 150_000 },
  midTurn: { enabled: true, tokens: 200_000 },
};

const tokens = (total: number): TurnTokens => ({
  input: total,
  output: 0,
  cachedRead: 0,
  cachedWrite: 0,
  total,
});

type Setup = {
  readonly session: AgentSession;
  readonly fake: FakeAgentSession;
  readonly activities: AgentActivity[];
  readonly reaches: string[];
  readonly inner: FakeAgentRuntime;
  readonly runtime: CompactingRuntime;
};

async function setup(
  compaction: CompactionSettings = BETWEEN_ONLY,
  harness: Harness = aHarness({ probe: PROBED }),
  onPermission: AgentSessionListener['onPermission'] = async () => ({ outcome: 'cancelled' }),
): Promise<Setup> {
  const inner = new FakeAgentRuntime();
  const runtime = new CompactingRuntime(
    mock<HarnessRuntime>(inner),
    new FixedSettings({ ...DEFAULT_SETTINGS, compaction }),
    new FixedClock(),
    models.compaction,
  );
  const activities: AgentActivity[] = [];
  const reaches: string[] = [];
  const [session] = await runtime.openSession({
    harness,
    cwd: '/work',
    instructions: 'You are Rita.',
    listener: {
      onActivity: (activity) => activities.push(activity),
      onReach: () => reaches.push('reach'),
      onPermission,
    },
  });
  return { session: session!, fake: inner.lastSession, activities, reaches, inner, runtime };
}

const usage = (used: number, size = 1_000_000): AgentActivity => ({
  type: 'usage',
  usage: { used, size },
});

/** Waits until the agent was sent `count` prompts. */
async function prompted(fake: FakeAgentSession, count: number): Promise<void> {
  await vi.waitFor(() => expect(fake.prompts).toHaveLength(count));
}

describe('CompactingRuntime', () => {
  describe('between turns', () => {
    it('compacts before the prompt when the context is at the limit', async () => {
      // Arrange
      const { session, fake, activities } = await setup();
      fake.emit(usage(150_000));

      // Act
      const turn = session.prompt([{ type: 'text', text: 'next' }]);
      await prompted(fake, 1);
      fake.emit(usage(40_000));
      fake.finishTurn('end_turn', tokens(10));
      await prompted(fake, 2);
      fake.finishTurn('end_turn', tokens(5));
      const [end] = await turn;

      // Assert
      expect({
        prompts: fake.prompts,
        compactContent: fake.contents[0],
        end,
        ours: activities.filter(
          (activity) => activity.type === 'compacting' || activity.type === 'compaction',
        ),
      }).toEqual({
        prompts: ['/compact', 'next'],
        compactContent: [{ type: 'text', text: '/compact' }],
        end: { stopReason: 'end_turn', tokens: tokens(15) },
        ours: [
          { type: 'compacting', active: true },
          {
            type: 'compaction',
            record: { at: TEST_NOW, reason: 'between-turns', before: 150_000, after: 40_000 },
          },
          { type: 'compacting', active: false },
        ],
      });
    });

    it('does not send the prompt when the user stops it as soon as it is asked for, and says so', async () => {
      // Arrange
      const { session, fake } = await setup();

      // Act
      const turn = session.prompt([{ type: 'text', text: 'next' }]);
      await session.cancel();
      const [end] = await turn;

      // Assert
      expect({ prompts: fake.prompts, end }).toEqual({
        prompts: [],
        end: { stopReason: 'cancelled', unsent: true },
      });
    });

    it.each([
      ['under the limit', [usage(149_999)]],
      ['without usage', []],
      ['with an unknown window and used under the setting', [usage(100_000, 0)]],
    ])('does not compact %s', async (_case, reports) => {
      // Arrange
      const { session, fake } = await setup();
      for (const report of reports) fake.emit(report);

      // Act
      const turn = session.prompt([{ type: 'text', text: 'next' }]);
      await prompted(fake, 1);
      fake.finishTurn();
      await turn;

      // Assert
      expect(fake.prompts).toEqual(['next']);
    });

    it.each([
      ['the harness offers no command', aHarness()],
      [
        'compaction is off for the harness',
        aHarness({ probe: PROBED, compaction: { mode: 'off' } }),
      ],
    ])('does not compact when %s', async (_case, harness) => {
      // Arrange
      const { session, fake } = await setup(BETWEEN_ONLY, harness);
      fake.emit(usage(500_000));

      // Act
      const turn = session.prompt([{ type: 'text', text: 'next' }]);
      await prompted(fake, 1);
      fake.finishTurn();
      await turn;

      // Assert
      expect(fake.prompts).toEqual(['next']);
    });

    it('does not compact when the between-turns limit is off', async () => {
      // Arrange
      const { session, fake } = await setup({
        ...BETWEEN_ONLY,
        betweenTurns: { enabled: false, tokens: 150_000 },
      });
      fake.emit(usage(500_000));

      // Act
      const turn = session.prompt([{ type: 'text', text: 'next' }]);
      await prompted(fake, 1);
      fake.finishTurn();
      await turn;

      // Assert
      expect(fake.prompts).toEqual(['next']);
    });

    it('uses the command the session advertises, and the one the user named', async () => {
      // Arrange
      const advertised = await setup(BETWEEN_ONLY, aHarness());
      const named = await setup(
        BETWEEN_ONLY,
        aHarness({ compaction: { mode: 'command', command: 'squash' } }),
      );
      advertised.fake.emit({ type: 'commands', commands: [{ name: 'compress' }] });

      // Act
      for (const { session, fake } of [advertised, named]) {
        fake.emit(usage(200_000));
        void session.prompt([{ type: 'text', text: 'next' }]);
        await prompted(fake, 1);
      }

      // Assert
      expect([advertised.fake.prompts, named.fake.prompts]).toEqual([['/compress'], ['/squash']]);
      expect(advertised.activities).toContainEqual({
        type: 'commands',
        commands: [{ name: 'compress' }],
      });
    });

    it('drops what the agent says while it compacts, and keeps its usage', async () => {
      // Arrange
      const { session, fake, activities } = await setup();
      fake.emit(usage(150_000));

      // Act
      const turn = session.prompt([{ type: 'text', text: 'next' }]);
      await prompted(fake, 1);
      fake.emit({ type: 'message', role: 'agent', text: 'Summary of the conversation' });
      fake.emit({ type: 'message', role: 'user', text: '/compact' });
      fake.emit(usage(40_000));
      fake.finishTurn();
      await prompted(fake, 2);
      fake.emit({ type: 'message', role: 'agent', text: 'Done.' });
      fake.finishTurn();
      await turn;

      // Assert
      expect(
        activities.filter((activity) => activity.type === 'message' || activity.type === 'usage'),
      ).toEqual([usage(150_000), usage(40_000), { type: 'message', role: 'agent', text: 'Done.' }]);
    });

    it('records an unknown after when the harness reports no usage while it compacts', async () => {
      // Arrange
      const { session, fake, activities } = await setup();
      fake.emit(usage(150_000));

      // Act
      void session.prompt([{ type: 'text', text: 'next' }]);
      await prompted(fake, 1);
      fake.finishTurn();
      await prompted(fake, 2);

      // Assert
      expect(activities).toContainEqual({
        type: 'compaction',
        record: { at: TEST_NOW, reason: 'between-turns', before: 150_000 },
      });
    });

    it('waits for a new usage report after a compaction whose result is unknown', async () => {
      // Arrange
      const { session, fake } = await setup();
      fake.emit(usage(150_000));
      const first = session.prompt([{ type: 'text', text: 'one' }]);
      await prompted(fake, 1);
      fake.finishTurn();
      await prompted(fake, 2);
      fake.finishTurn();
      await first;

      // Act
      const second = session.prompt([{ type: 'text', text: 'two' }]);
      await prompted(fake, 3);
      fake.finishTurn();
      await second;

      // Assert
      expect(fake.prompts).toEqual(['/compact', 'one', 'two']);
    });

    it('marks a failed compaction and waits for the context to grow before trying again', async () => {
      // Arrange
      const { session, fake, activities } = await setup();
      fake.emit(usage(150_000));
      const first = session.prompt([{ type: 'text', text: 'one' }]);
      await prompted(fake, 1);
      fake.failTurn('The agent failed');
      await prompted(fake, 2);
      fake.finishTurn();
      await first;

      // Act
      fake.emit(usage(179_999));
      const second = session.prompt([{ type: 'text', text: 'two' }]);
      await prompted(fake, 3);
      fake.finishTurn();
      await second;
      fake.emit(usage(180_000));
      void session.prompt([{ type: 'text', text: 'three' }]);
      await prompted(fake, 4);

      // Assert
      expect({
        prompts: fake.prompts,
        failed: activities.find((activity) => activity.type === 'compaction'),
      }).toEqual({
        prompts: ['/compact', 'one', 'two', '/compact'],
        failed: {
          type: 'compaction',
          record: { at: TEST_NOW, reason: 'between-turns', before: 150_000, failed: true },
        },
      });
    });

    it('marks a compaction failed when the context stays at the limit', async () => {
      // Arrange
      const { session, fake, activities } = await setup();
      fake.emit(usage(150_000));

      // Act
      void session.prompt([{ type: 'text', text: 'next' }]);
      await prompted(fake, 1);
      fake.emit(usage(150_000));
      fake.finishTurn();
      await prompted(fake, 2);

      // Assert
      expect(activities).toContainEqual({
        type: 'compaction',
        record: {
          at: TEST_NOW,
          reason: 'between-turns',
          before: 150_000,
          after: 150_000,
          failed: true,
        },
      });
    });

    it('marks a compaction failed when its turn does not end normally', async () => {
      // Arrange
      const { session, fake, activities } = await setup();
      fake.emit(usage(150_000));

      // Act
      void session.prompt([{ type: 'text', text: 'next' }]);
      await prompted(fake, 1);
      fake.finishTurn('refusal');
      await prompted(fake, 2);

      // Assert
      expect(activities).toContainEqual({
        type: 'compaction',
        record: { at: TEST_NOW, reason: 'between-turns', before: 150_000, failed: true },
      });
    });

    it('gives the turn back cancelled, without the prompt, when the user stops it while it compacts', async () => {
      // Arrange
      const { session, fake, activities } = await setup();
      fake.emit(usage(150_000));

      // Act
      const turn = session.prompt([{ type: 'text', text: 'next' }]);
      await prompted(fake, 1);
      await session.cancel();
      const [end] = await turn;

      // Assert
      expect({
        prompts: fake.prompts,
        end,
        ours: activities.filter(
          (activity) => activity.type === 'compacting' || activity.type === 'compaction',
        ),
      }).toEqual({
        prompts: ['/compact'],
        end: { stopReason: 'cancelled', unsent: true },
        ours: [
          { type: 'compacting', active: true },
          { type: 'compacting', active: false },
        ],
      });
    });

    it('does not send the prompt when the user stopped while it compacted, even if the compaction finished', async () => {
      // Arrange
      const { session, fake, activities } = await setup();
      fake.emit(usage(150_000));
      fake.holdCancel = true;
      const turn = session.prompt([{ type: 'text', text: 'next' }]);
      await prompted(fake, 1);

      // Act
      await session.cancel();
      fake.emit(usage(40_000));
      fake.finishTurn('end_turn', tokens(10));
      const [end] = await turn;

      // Assert
      expect({
        prompts: fake.prompts,
        end,
        compactions: activities.filter((activity) => activity.type === 'compaction').length,
        last: activities.at(-1),
      }).toEqual({
        prompts: ['/compact'],
        end: { stopReason: 'cancelled', tokens: tokens(10), unsent: true },
        compactions: 1,
        last: { type: 'compacting', active: false },
      });
    });

    it('records nothing and sends nothing more when its session closes while it compacts', async () => {
      // Arrange
      const { session, fake, activities } = await setup();
      fake.emit(usage(150_000));
      const turn = session.prompt([{ type: 'text', text: 'next' }]);
      await prompted(fake, 1);

      // Act
      await session.close();
      fake.failTurn('The session closed');
      const [end] = await turn;

      // Assert
      expect({
        prompts: fake.prompts,
        end,
        ours: activities.filter(
          (activity) => activity.type === 'compacting' || activity.type === 'compaction',
        ),
      }).toEqual({
        prompts: ['/compact'],
        end: { stopReason: 'cancelled', unsent: true },
        ours: [
          { type: 'compacting', active: true },
          { type: 'compacting', active: false },
        ],
      });
    });

    it('passes a failed prompt on', async () => {
      // Arrange
      const { session, fake } = await setup();

      // Act
      const turn = session.prompt([{ type: 'text', text: 'next' }]);
      await prompted(fake, 1);
      fake.failTurn('The agent failed');
      const [, failure] = await turn;

      // Assert
      expect(failure?.message).toContain('The agent failed');
    });

    it('lets the permission questions through to the listener', async () => {
      // Arrange
      const { fake } = await setup();

      // Act
      const decision = await fake.requestPermission({ id: 'p-1', title: 'Run tests', options: [] });

      // Assert
      expect(decision).toEqual({ outcome: 'cancelled' });
    });
  });

  describe('mid-turn', () => {
    const ours = (activities: AgentActivity[]) =>
      activities.filter(
        (activity) => activity.type === 'compacting' || activity.type === 'compaction',
      );

    it('cancels at the first safe point after the limit, compacts and continues', async () => {
      // Arrange
      const { session, fake, activities } = await setup(MID_ONLY);
      const turn = session.prompt([{ type: 'text', text: 'work' }]);
      await prompted(fake, 1);

      // Act
      fake.emit({ type: 'tool', toolCallId: 't1', status: 'in_progress' });
      fake.emit({ type: 'tool', toolCallId: 't2', status: 'pending' });
      fake.emit(usage(210_000));
      fake.emit({ type: 'tool', toolCallId: 't2', status: 'failed' });
      fake.emit({ type: 'tool', toolCallId: 't1', title: 'Reading' });
      const waiting = fake.cancelled;
      fake.emit({ type: 'tool', toolCallId: 't1', status: 'completed' });
      await prompted(fake, 2);
      fake.emit(usage(40_000));
      fake.finishTurn('end_turn', tokens(3));
      await prompted(fake, 3);
      fake.finishTurn('max_tokens', tokens(4));
      const [end] = await turn;

      // Assert
      expect({
        waiting,
        cancelled: fake.cancelled,
        prompts: fake.prompts,
        end,
        ours: ours(activities),
      }).toEqual({
        waiting: 0,
        cancelled: 1,
        prompts: ['work', '/compact', CONTINUE_MESSAGE],
        end: { stopReason: 'max_tokens', tokens: tokens(7) },
        ours: [
          { type: 'compacting', active: true },
          {
            type: 'compaction',
            record: { at: TEST_NOW, reason: 'mid-turn', before: 210_000, after: 40_000 },
          },
          { type: 'compacting', active: false },
        ],
      });
    });

    it('waits while a permission question is open', async () => {
      // Arrange
      let answer: (decision: PermissionDecision) => void = () => undefined;
      const { session, fake } = await setup(MID_ONLY, aHarness({ probe: PROBED }), () => {
        return new Promise((resolve) => {
          answer = resolve;
        });
      });
      void session.prompt([{ type: 'text', text: 'work' }]);
      await prompted(fake, 1);
      const question = fake.requestPermission({ id: 'p-1', title: 'Run tests', options: [] });

      // Act
      fake.emit(usage(210_000));
      const waiting = fake.cancelled;
      answer({ outcome: 'cancelled' });
      await question;

      // Assert
      expect({ waiting, cancelled: fake.cancelled }).toEqual({ waiting: 0, cancelled: 1 });
    });

    it('drops the echo of the continue message, and keeps what the agent says when it continues', async () => {
      // Arrange
      const { session, fake, activities } = await setup(MID_ONLY);
      const turn = session.prompt([{ type: 'text', text: 'work' }]);
      await prompted(fake, 1);
      fake.emit(usage(210_000));
      await prompted(fake, 2);
      fake.emit(usage(40_000));
      fake.finishTurn();
      await prompted(fake, 3);

      // Act
      fake.emit({ type: 'message', role: 'user', text: CONTINUE_MESSAGE });
      fake.emit({ type: 'message', role: 'agent', text: 'Carrying on.' });
      fake.finishTurn();
      await turn;

      // Assert
      expect(activities.filter((activity) => activity.type === 'message')).toEqual([
        { type: 'message', role: 'agent', text: 'Carrying on.' },
      ]);
    });

    it('ends the prompt cancelled when the user stops it while it compacts', async () => {
      // Arrange
      const { session, fake, activities } = await setup(MID_ONLY);
      const turn = session.prompt([{ type: 'text', text: 'work' }]);
      await prompted(fake, 1);
      fake.emit(usage(210_000));
      await prompted(fake, 2);

      // Act
      await session.cancel();
      const [end] = await turn;

      // Assert
      expect({ end, prompts: fake.prompts, last: activities.at(-1) }).toEqual({
        end: { stopReason: 'cancelled' },
        prompts: ['work', '/compact'],
        last: { type: 'compacting', active: false },
      });
    });

    it('does not ask the agent to continue when the user stopped while it compacted, even if the compaction finished', async () => {
      // Arrange
      const { session, fake } = await setup(MID_ONLY);
      const turn = session.prompt([{ type: 'text', text: 'work' }]);
      await prompted(fake, 1);
      fake.emit(usage(210_000));
      await prompted(fake, 2);
      fake.holdCancel = true;

      // Act
      await session.cancel();
      fake.emit(usage(40_000));
      fake.finishTurn('end_turn');
      const [end] = await turn;

      // Assert
      expect({ end, prompts: fake.prompts }).toEqual({
        end: { stopReason: 'cancelled' },
        prompts: ['work', '/compact'],
      });
    });

    it('does not ask the agent to continue when its session closes while it compacts', async () => {
      // Arrange
      const { session, fake, activities } = await setup(MID_ONLY);
      const turn = session.prompt([{ type: 'text', text: 'work' }]);
      await prompted(fake, 1);
      fake.emit(usage(210_000));
      await prompted(fake, 2);

      // Act
      await session.close();
      fake.failTurn('The session closed');
      const [end] = await turn;

      // Assert
      expect({
        end,
        prompts: fake.prompts,
        compactions: activities.filter((activity) => activity.type === 'compaction').length,
        last: activities.at(-1),
      }).toEqual({
        end: { stopReason: 'cancelled' },
        prompts: ['work', '/compact'],
        compactions: 0,
        last: { type: 'compacting', active: false },
      });
    });

    it('counts the tokens of the work and of the compaction the user stopped', async () => {
      // Arrange
      const { session, fake } = await setup(MID_ONLY);
      const turn = session.prompt([{ type: 'text', text: 'work' }]);
      await prompted(fake, 1);
      fake.holdCancel = true;
      fake.emit(usage(210_000));
      fake.finishTurn('cancelled', tokens(100));
      await prompted(fake, 2);

      // Act
      await session.cancel();
      fake.finishTurn('cancelled', tokens(7));
      const [end] = await turn;

      // Assert
      expect(end).toEqual({ stopReason: 'cancelled', tokens: tokens(107) });
    });

    it('waits for the context to grow before compacting between turns after a mid-turn compaction that stayed over that limit', async () => {
      // Arrange
      const both: CompactionSettings = {
        betweenTurns: { enabled: true, tokens: 150_000 },
        midTurn: { enabled: true, tokens: 200_000 },
      };
      const { session, fake } = await setup(both);
      const turn = session.prompt([{ type: 'text', text: 'work' }]);
      await prompted(fake, 1);
      fake.emit(usage(210_000));
      await prompted(fake, 2);
      fake.emit(usage(160_000));
      fake.finishTurn('end_turn');
      await prompted(fake, 3);
      fake.finishTurn('end_turn');
      await turn;

      // Act
      void session.prompt([{ type: 'text', text: 'next' }]);
      await prompted(fake, 4);
      fake.emit(usage(189_999));
      fake.finishTurn('end_turn');
      void session.prompt([{ type: 'text', text: 'then' }]);
      await prompted(fake, 5);
      fake.emit(usage(190_000));
      fake.finishTurn('end_turn');
      void session.prompt([{ type: 'text', text: 'last' }]);
      await prompted(fake, 6);

      // Assert
      expect(fake.prompts).toEqual([
        'work',
        '/compact',
        CONTINUE_MESSAGE,
        'next',
        'then',
        '/compact',
      ]);
    });

    it('does not take the user’s cancel for its own', async () => {
      // Arrange
      const { session, fake, activities } = await setup(MID_ONLY);
      const turn = session.prompt([{ type: 'text', text: 'work' }]);
      await prompted(fake, 1);

      // Act
      await session.cancel();
      const [end] = await turn;

      // Assert
      expect({ end, prompts: fake.prompts, ours: ours(activities) }).toEqual({
        end: { stopReason: 'cancelled' },
        prompts: ['work'],
        ours: [],
      });
    });

    it('does not compact when the turn ends on its own before its cancel lands', async () => {
      // Arrange
      const { session, fake } = await setup(MID_ONLY);
      fake.holdCancel = true;
      const turn = session.prompt([{ type: 'text', text: 'work' }]);
      await prompted(fake, 1);

      // Act
      fake.emit(usage(210_000));
      fake.finishTurn('end_turn');
      const [end] = await turn;

      // Assert
      expect({ cancelled: fake.cancelled, end, prompts: fake.prompts }).toEqual({
        cancelled: 1,
        end: { stopReason: 'end_turn' },
        prompts: ['work'],
      });
    });

    it('continues when the compaction failed, and waits for the context to grow before trying again', async () => {
      // Arrange
      const { session, fake, activities } = await setup(MID_ONLY);
      void session.prompt([{ type: 'text', text: 'work' }]);
      await prompted(fake, 1);
      fake.emit(usage(210_000));
      await prompted(fake, 2);
      fake.failTurn('The agent failed');
      await prompted(fake, 3);

      // Act
      fake.emit(usage(249_999));
      const waiting = fake.cancelled;
      fake.emit(usage(250_000));

      // Assert
      expect({
        prompts: fake.prompts,
        waiting,
        cancelled: fake.cancelled,
        failed: activities.find((activity) => activity.type === 'compaction'),
      }).toEqual({
        prompts: ['work', '/compact', CONTINUE_MESSAGE],
        waiting: 1,
        cancelled: 2,
        failed: {
          type: 'compaction',
          record: { at: TEST_NOW, reason: 'mid-turn', before: 210_000, failed: true },
        },
      });
    });

    it('compacts again only when the context passes the limit again', async () => {
      // Arrange
      const { session, fake } = await setup(MID_ONLY);
      void session.prompt([{ type: 'text', text: 'work' }]);
      await prompted(fake, 1);
      fake.emit(usage(210_000));
      await prompted(fake, 2);
      fake.emit(usage(40_000));
      fake.finishTurn();
      await prompted(fake, 3);

      // Act
      fake.emit(usage(150_000));
      const waiting = fake.cancelled;
      fake.emit(usage(205_000));
      await prompted(fake, 4);

      // Assert
      expect({ waiting, prompts: fake.prompts }).toEqual({
        waiting: 1,
        prompts: ['work', '/compact', CONTINUE_MESSAGE, '/compact'],
      });
    });

    it('does not cancel for a report between turns', async () => {
      // Arrange
      const { fake } = await setup(MID_ONLY);

      // Act
      fake.emit(usage(210_000));

      // Assert
      expect(fake.cancelled).toBe(0);
    });
  });

  describe('the session', () => {
    it('is the agent’s session in everything else', async () => {
      // Arrange
      const { session, fake } = await setup();

      // Act
      await session.setMode('plan');
      await session.setModel('sonnet');
      await session.setEffort('high');
      await session.cancel();
      await session.close();

      // Assert
      expect({
        id: session.id,
        controls: session.controls,
        resumed: session.resumed,
        acceptsImages: session.acceptsImages,
        calls: [fake.modes, fake.models, fake.efforts, fake.cancelled, fake.closed],
      }).toEqual({
        id: fake.id,
        controls: fake.controls,
        resumed: false,
        acceptsImages: true,
        calls: [['plan'], ['sonnet'], ['high'], 1, true],
      });
    });

    it('passes a session that does not open on', async () => {
      // Arrange
      const inner = new FakeAgentRuntime();
      const runtime = new CompactingRuntime(
        mock<HarnessRuntime>(inner),
        new FixedSettings(),
        new FixedClock(),
        models.compaction,
      );
      inner.nextFailure = new HarnessUnavailableFailure('harness-1', 'gone');

      // Act
      const [, failure] = await runtime.openSession({
        harness: aHarness(),
        cwd: '/work',
        instructions: '',
        listener: {
          onActivity: () => undefined,
          onReach: () => undefined,
          onPermission: async () => ({ outcome: 'cancelled' }),
        },
      });

      // Assert
      expect(failure?.name).toBe('HarnessUnavailableFailure');
    });
  });

  describe('the runtime', () => {
    it('passes on that the agent reached for a tool', async () => {
      // Arrange
      const { fake, reaches } = await setup();

      // Act
      fake.reach();

      // Assert
      expect(reaches).toEqual(['reach']);
    });

    it('passes everything but sessions through', async () => {
      // Arrange
      const { inner, runtime } = await setup();
      const harness = aHarness();

      // Act
      const results = [
        await runtime.probe(harness),
        await runtime.authenticate(harness, 'login'),
        await runtime.signInStatus(harness),
        await runtime.signOut(harness),
        await runtime.listSessions(harness, '/work'),
      ];
      await runtime.stopChecks();
      await runtime.shutdown();

      // Assert
      expect(inner.checksStopped).toBe(true);
      expect({ results, authenticated: inner.authenticated, shutDown: inner.shutDown }).toEqual({
        results: [
          inner.probeResult,
          Ok(undefined),
          Ok({ state: 'unknown', accounts: [], canSignOut: false }),
          Ok(undefined),
          Ok({ sessions: [], resumable: true }),
        ],
        authenticated: ['harness-1:login'],
        shutDown: true,
      });
    });
  });

  describe('a session that is to use no tool', () => {
    it('is never compacted, however full its context', async () => {
      // Arrange
      const inner = new FakeAgentRuntime();
      const runtime = new CompactingRuntime(
        mock<HarnessRuntime>(inner),
        new FixedSettings({ ...DEFAULT_SETTINGS, compaction: BETWEEN_ONLY }),
        new FixedClock(),
        models.compaction,
      );
      const [session] = await runtime.openSession({
        harness: aHarness({ probe: PROBED }),
        cwd: '/work',
        instructions: 'You answer one question.',
        toolless: true,
        listener: {
          onActivity: () => undefined,
          onReach: () => undefined,
          onPermission: async () => ({ outcome: 'cancelled' }),
        },
      });
      inner.lastSession.emit(usage(900_000));

      // Act
      const prompted = session!.prompt([{ type: 'text', text: 'Which rules?' }]);
      await flush();
      inner.lastSession.finishTurn();
      await prompted;

      // Assert
      expect(inner.lastSession.prompts).toEqual(['Which rules?']);
    });
  });

  describe('a permission request', () => {
    it('goes on with the full text that came beside it', async () => {
      // Arrange
      const asked: unknown[] = [];
      const { inner } = await setup(BETWEEN_ONLY, aHarness({ probe: PROBED }), async (...given) => {
        asked.push(...given);
        return { outcome: 'cancelled' };
      });
      const request = { id: 'p1', title: 'Run tests', options: [] };
      const reviewInput = { title: 'Run tests', input: { command: 'npm test' } };

      // Act
      await inner.lastSession.requestPermission(request, reviewInput);

      // Assert
      expect(asked).toEqual([request, reviewInput]);
    });
  });
});
