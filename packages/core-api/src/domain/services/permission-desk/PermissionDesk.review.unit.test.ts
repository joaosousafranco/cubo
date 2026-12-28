import { type AutonomyLevel, PRESET_LEVELS } from '@cubo/contract/kernel/Autonomy';
import type { PermissionReview, ReviewFailureCause } from '@cubo/contract/kernel/RuleReview';
import { WrittenOutTexts } from '@cubo/contract/kernel/WrittenOutTexts';
import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import { aHarness, anAgentType, aTask } from '../../../../test/builders';
import { InMemoryRepository } from '../../../../test/InMemoryRepository';
import { InMemoryTranscriptStore } from '../../../../test/InMemoryTranscriptStore';
import { TestModels } from '../../../../test/TestModels';
import { flush } from '../../../../test/TestOffice';
import { FixedClock, RecordingEvents, SequentialIds } from '../../../../test/TestSystem';
import type { AgentType } from '../../models/AgentType';
import { CommandNotAllowedFailure } from '../../models/CommandNotAllowedFailure';
import type { Harness } from '../../models/Harness';
import { OfficeAddresses } from '../../models/OfficeAddresses';
import type { ReviewInput } from '../../models/ReviewInput';
import type { Rule } from '../../models/Rule';
import type { RuleReviewVerdict } from '../../models/RuleReviewVerdict';
import type { Task } from '../../models/Task';
import { UncheckedRequests } from '../../models/UncheckedRequests';
import type { MachineAddresses } from '../../ports/MachineAddresses';
import type { ActingLog } from '../acting-log/ActingLog';
import type { FloorLead } from '../floor-lead/FloorLead';
import type { RuleReviewer } from '../rule-reviewer/RuleReviewer';
import type { RulesService } from '../rules-service/RulesService';
import type { SpecChangeService } from '../spec-change-service/SpecChangeService';
import { TaskJournal } from '../task-journal/TaskJournal';
import { type CommandToStart, PermissionDesk, RULE_REFUSAL_TOLD } from './PermissionDesk';

const models = new TestModels();

const SENTENCE = 'Ask me before anything is published';
const REASON = 'It publishes the package to everyone.';
const RULE: Rule = {
  id: 'rule-1',
  kind: 'sentence',
  title: 'Publishing',
  text: SENTENCE,
  outcome: 'ask',
  builtIn: false,
  createdAt: '2026-12-28T10:00:00.000Z',
};
const ALWAYS: Rule = { ...RULE, id: 'rule-2', kind: 'exact', title: 'Always' };
const review = (overrides: Partial<PermissionReview> = {}): PermissionReview => ({
  verdict: 'none',
  reason: REASON,
  ms: 7,
  harnessId: 'claude-code',
  ...overrides,
});
const NONE: RuleReviewVerdict = { kind: 'none', review: review() };
const ASK: RuleReviewVerdict = { kind: 'ask', rule: RULE, review: review({ verdict: 'ask' }) };
const BLOCK: RuleReviewVerdict = {
  kind: 'block',
  rule: RULE,
  review: review({ verdict: 'block' }),
};
const failed = (cause: ReviewFailureCause): RuleReviewVerdict => ({
  kind: 'failed',
  review: { verdict: 'failed', cause, ms: 0 },
});

const OPTIONS = [
  { id: 'ok', name: 'Allow', kind: 'allow_once' as const },
  { id: 'no', name: 'Reject', kind: 'reject_once' as const },
];
const REQUEST = {
  id: 'p1',
  title: 'Publish',
  toolKind: 'execute' as const,
  command: 'ls',
  options: OPTIONS,
};
const INPUT: ReviewInput = { title: 'Publish', input: { command: 'ls' } };
const RUN: CommandToStart = {
  command: 'npm',
  args: ['publish'],
  env: {},
  cwd: '/work/orders-api',
  taskFolder: '/work/orders-api',
};

/** A task whose dial holds commands at this level. */
const taskAt = (level: AutonomyLevel, overrides: Partial<Task> = {}): Task =>
  aTask({ status: 'working', levels: { ...PRESET_LEVELS.careful, run: level }, ...overrides });

/** A promise the test settles when it wants to. */
function later<T>() {
  let settle: (value: T) => void = () => undefined;
  const promise = new Promise<T>((resolve) => {
    settle = resolve;
  });
  return { promise, settle };
}

type Given = {
  readonly task?: Task;
  readonly verdict?: RuleReviewVerdict;
  /** No rule written as a sentence applies. */
  readonly noRules?: true;
  readonly harness?: Harness;
  readonly limit?: { readonly title: string };
  readonly standing?: Rule;
  readonly agentType?: AgentType;
  readonly allowed?: RulesService['allowed'];
  readonly Desk?: typeof PermissionDesk;
};

async function office({
  task = taskAt('go'),
  verdict = NONE,
  noRules,
  harness = aHarness(),
  limit,
  standing,
  agentType,
  allowed = async () => standing,
  Desk = PermissionDesk,
}: Given = {}) {
  const clock = new FixedClock();
  const events = new RecordingEvents();
  const journal = new TaskJournal(
    new InMemoryRepository([task]),
    new InMemoryTranscriptStore(),
    events,
    clock,
    new SequentialIds(),
    models.taskLifecycle,
    models.agentActivities,
    models.transcript,
  );
  await journal.load();
  const check = vi.fn<RuleReviewer['check']>(async () => verdict);
  const forget = vi.fn<RuleReviewer['forget']>();
  const unjudged = vi.fn<RuleReviewer['unjudged']>((_task, cause) => failed(cause));
  const answerMidTurn = vi.fn<FloorLead['answerMidTurn']>(async () => ({ kind: 'user' }));
  const permissions = new Desk(
    journal,
    clock,
    new InMemoryRepository<AgentType>(agentType ? [agentType] : []),
    mock<ActingLog>({ goneAhead: () => undefined }),
    mock<RulesService>({
      brokenByValue: () => undefined,
      broken: async () => limit,
      allowed,
    }),
    models.permissionPolicy,
    models.taskLifecycle,
    mock<SpecChangeService>({ approved: async () => undefined }),
    new OfficeAddresses(mock<MachineAddresses>({ addresses: () => [] })),
    new SequentialIds(),
    mock<FloorLead>({ answerMidTurn }),
    new WrittenOutTexts(),
    models.exactRequests,
    models.requestKinds,
    mock<RuleReviewer>({ applies: () => !noRules, check, forget, unjudged }),
    new UncheckedRequests(models.browser),
    new InMemoryRepository<Harness>([harness]),
  );
  const now = () => journal.get('task-1')!;
  const card = () => now().pendingPermission;
  const entries = async () =>
    (await journal.transcript('task-1'))[0]!.filter((entry) => entry.kind === 'permission');
  /** What became of an ask: its answer, or the card it waits on. */
  const outcome = async (asking: ReturnType<PermissionDesk['ask']>) => {
    let decision: Awaited<typeof asking> | undefined;
    void asking.then((given) => {
      decision = given;
    });
    await flush();
    return decision ?? 'card';
  };
  return {
    journal,
    events,
    permissions,
    check,
    forget,
    unjudged,
    answerMidTurn,
    now,
    card,
    entries,
    outcome,
  };
}

describe('PermissionDesk, rules written in the person’s own words', () => {
  describe('the precedence matrix', () => {
    const refusals = ['a limit', 'an ability', 'nothing'] as const;
    const verdicts = [
      ['block', BLOCK],
      ['ask', ASK],
      ['none', NONE],
      ['a failed check', failed('timeout')],
    ] as const;
    const rows = refusals.flatMap((refusal) =>
      verdicts.flatMap(([said, verdict]) =>
        (['go', 'tell', 'ask'] as const).flatMap((level) =>
          [true, false].map((always) => {
            const expected =
              refusal !== 'nothing' || said === 'block'
                ? 'refused'
                : said === 'none' && (always || level !== 'ask')
                  ? 'allowed'
                  : 'card';
            return { refusal, said, verdict, level, always, expected };
          }),
        ),
      ),
    );

    it.each(rows)(
      'with $refusal refusing, $said, the dial at $level and “Always” $always: $expected',
      async ({ refusal, verdict, level, always, expected }) => {
        // Arrange
        const desked = await office({
          task: taskAt(level),
          verdict,
          ...(refusal === 'a limit' ? { limit: { title: 'No listing' } } : {}),
          ...(refusal === 'an ability'
            ? { agentType: anAgentType({ id: aTask().agentTypeId, mayRun: false }) }
            : {}),
          ...(always ? { standing: ALWAYS } : {}),
        });

        // Act
        const decided = await desked.outcome(desked.permissions.ask('task-1', REQUEST, INPUT));

        // Assert
        const said =
          decided === 'card' ? 'card' : decided.outcome === 'selected' && decided.optionId;
        expect([said, desked.check.mock.calls.length]).toEqual([
          { refused: 'no', allowed: 'ok', card: 'card' }[expected],
          refusal === 'nothing' ? 1 : 0,
        ]);
      },
    );
  });

  describe('happy path, what is checked', () => {
    it('gives the reviewer the request, its row and its full text, apart from the request', async () => {
      // Arrange
      const desked = await office();

      // Act
      await desked.permissions.ask('task-1', REQUEST, INPUT);

      // Assert
      expect(desked.check.mock.calls).toEqual([
        [
          expect.objectContaining({ id: 'task-1' }),
          expect.not.objectContaining({ command: expect.anything() }),
          'run',
          expect.any(AbortSignal),
          INPUT,
        ],
      ]);
    });

    it.each<[string, Parameters<PermissionDesk['ask']>[1], ReviewInput | 'none', number]>([
      ['a plain read', { ...REQUEST, toolKind: 'read', command: undefined }, 'none', 0],
      ['a read that runs a command', { ...REQUEST, toolKind: 'read' }, 'none', 1],
      [
        'a read that names one in its input',
        { ...REQUEST, toolKind: 'read', command: undefined },
        INPUT,
        1,
      ],
      [
        'a read whose start is a command',
        {
          ...REQUEST,
          toolKind: 'read',
          command: undefined,
          starts: { command: 'ls', args: [] },
        },
        'none',
        1,
      ],
      [
        'a read of an input with no command',
        { ...REQUEST, toolKind: 'read', command: undefined },
        { title: 'Read', input: 'a.txt' },
        0,
      ],
      ['a question', { ...REQUEST, question: true }, INPUT, 0],
    ])('checks %s the times it should', async (_case, request, input, times) => {
      // Arrange
      const desked = await office({ task: taskAt('go') });

      // Act
      void desked.permissions.ask('task-1', request, input);
      await flush();

      // Assert
      expect(desked.check).toHaveBeenCalledTimes(times);
    });

    it('checks a read that runs a command on the row of commands', async () => {
      // Arrange
      const desked = await office();

      // Act
      await desked.permissions.ask('task-1', { ...REQUEST, toolKind: 'read' }, INPUT);

      // Assert
      expect(desked.check.mock.calls[0]![2]).toBe('run');
    });

    it('does not check a plan', async () => {
      // Arrange
      const desked = await office({ task: taskAt('go', { planFirst: true }) });

      // Act
      void desked.permissions.ask('task-1', { ...REQUEST, toolKind: 'switch_mode' }, INPUT);
      await flush();

      // Assert
      expect(desked.check).not.toHaveBeenCalled();
    });

    it('asks the person every time, and no model, for a task on Gemini CLI', async () => {
      // Arrange
      const desked = await office({
        task: taskAt('go', { harnessId: 'gemini-cli' }),
        harness: aHarness({ id: 'gemini-cli' }),
      });

      // Act
      const decided = await desked.outcome(desked.permissions.ask('task-1', REQUEST, INPUT));

      // Assert
      expect([decided, desked.card()?.review?.cause, desked.check.mock.calls]).toEqual([
        'card',
        'harness',
        [],
      ]);
    });

    it('sends the office’s own web actions to the person as not checked', async () => {
      // Arrange
      const desked = await office();
      const click: ReviewInput = { title: 'Click', tool: 'web_click', onceOnly: true };

      // Act
      const decided = await desked.outcome(desked.permissions.ask('task-1', REQUEST, click));

      // Assert
      expect([decided, desked.card()?.review?.cause, desked.check.mock.calls]).toEqual([
        'card',
        'web-action',
        [],
      ]);
    });

    it('can check only what the dial would let go', async () => {
      // Arrange
      class OnlyGoing extends PermissionDesk {
        protected override readonly reviewOnlyGoing = true;
      }
      const waiting = await office({ task: taskAt('ask'), Desk: OnlyGoing });
      const going = await office({ task: taskAt('go'), Desk: OnlyGoing });

      // Act
      void waiting.permissions.ask('task-1', REQUEST, INPUT);
      await going.permissions.ask('task-1', REQUEST, INPUT);
      await flush();

      // Assert
      expect([waiting.check.mock.calls.length, going.check.mock.calls.length]).toEqual([0, 1]);
    });
  });

  describe('happy path, a floor with no such rules', () => {
    it('asks nothing of the reviewer and shows no check', async () => {
      // Arrange
      const desked = await office({ noRules: true });

      // Act
      const decision = await desked.permissions.ask('task-1', REQUEST, INPUT);

      // Assert
      expect({
        decision,
        checks: desked.check.mock.calls,
        entries: await desked.entries(),
        checking: desked.now().checkingRules,
      }).toEqual({
        decision: { outcome: 'selected', optionId: 'ok' },
        checks: [],
        entries: [expect.not.objectContaining({ review: expect.anything() })],
        checking: undefined,
      });
    });
  });

  describe('happy path, what the person sees', () => {
    it('shows the rule and the reason on the card, and keeps both once answered', async () => {
      // Arrange
      const desked = await office({ verdict: ASK });
      const asking = desked.permissions.ask('task-1', REQUEST, INPUT);
      await flush();
      const shown = desked.card()!;

      // Act
      desked.permissions.answer('task-1', shown.id, 'ok');
      await asking;

      // Assert
      expect([shown.review, shown.always, shown.question, await desked.entries()]).toEqual([
        { ...ASK.review, rule: SENTENCE },
        undefined,
        undefined,
        [expect.objectContaining({ outcome: 'allowed', rule: SENTENCE, review: ASK.review })],
      ]);
    });

    it('lists the block rules a failed check did not hold the request against', async () => {
      // Arrange
      const verdict: RuleReviewVerdict = {
        kind: 'failed',
        review: { verdict: 'failed', cause: 'too-long', ms: 0, unchecked: [SENTENCE] },
      };
      const desked = await office({ verdict });

      // Act
      void desked.permissions.ask('task-1', REQUEST, INPUT);
      await flush();

      // Assert
      expect(desked.card()?.review).toEqual(verdict.review);
    });

    it('keeps the check on the entry of a card withdrawn', async () => {
      // Arrange
      const desked = await office({ verdict: ASK });
      void desked.permissions.ask('task-1', REQUEST, INPUT);
      await flush();

      // Act
      desked.permissions.cancel('task-1');

      // Assert
      expect(await desked.entries()).toEqual([
        expect.objectContaining({ outcome: 'cancelled', rule: SENTENCE, review: ASK.review }),
      ]);
    });

    it('offers “Always” where no rule applies and the dial asks', async () => {
      // Arrange
      const desked = await office({ task: taskAt('ask') });

      // Act
      void desked.permissions.ask(
        'task-1',
        { ...REQUEST, title: 'ls' },
        { title: 'ls', input: { command: 'ls' } },
      );
      await flush();

      // Assert
      expect([desked.card()?.always, desked.card()?.review]).toEqual([true, NONE.review]);
    });

    it('refuses a blocked request once, noting the rule and the reason', async () => {
      // Arrange
      const desked = await office({ verdict: BLOCK });

      // Act
      const decision = await desked.permissions.ask('task-1', REQUEST, INPUT);

      // Assert
      expect([decision, await desked.entries()]).toEqual([
        { outcome: 'selected', optionId: 'no', unasked: RULE_REFUSAL_TOLD },
        [expect.objectContaining({ outcome: 'auto-denied', rule: SENTENCE, review: BLOCK.review })],
      ]);
    });

    it('never gives the reason to the agent or the floor’s director', async () => {
      // Arrange
      const blocked = await office({ verdict: BLOCK });
      const asked = await office({ verdict: ASK });

      // Act
      const refusal = await blocked.permissions.ask('task-1', REQUEST, INPUT);
      const asking = asked.permissions.ask('task-1', REQUEST, INPUT);
      await flush();
      asked.permissions.answer('task-1', asked.card()!.id, 'no');

      // Assert
      expect([JSON.stringify([refusal, await asking]), asked.answerMidTurn.mock.calls]).toEqual([
        expect.not.stringContaining(REASON),
        [],
      ]);
    });

    it('stores, shows and tells nothing of the full text', async () => {
      // Arrange
      const desked = await office({ verdict: ASK });
      const full: ReviewInput = {
        title: 'Publish',
        input: { command: 'ls', secretly: 'ONLY-FULL' },
      };
      const asking = desked.permissions.ask('task-1', REQUEST, full);
      await flush();
      const waiting = JSON.stringify(desked.now());

      // Act
      desked.permissions.answer('task-1', desked.card()!.id, 'ok');
      await asking;

      // Assert
      const kept = [waiting, desked.now(), await desked.entries(), desked.events.events];
      expect(JSON.stringify(kept)).not.toContain('ONLY-FULL');
    });
  });

  describe('happy path, while the check runs', () => {
    it('shows the task as checking until the last of its checks ends', async () => {
      // Arrange
      const first = later<RuleReviewVerdict>();
      const second = later<RuleReviewVerdict>();
      const desked = await office();
      desked.check.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
      const one = desked.permissions.ask('task-1', REQUEST, INPUT);
      const two = desked.permissions.ask('task-1', REQUEST, INPUT);
      await flush();
      const both = desked.now().checkingRules;

      // Act
      first.settle(NONE);
      await one;
      const oneLeft = desked.now().checkingRules;
      second.settle(NONE);
      await two;

      // Assert
      expect([both, oneLeft, desked.now().checkingRules]).toEqual([true, true, undefined]);
    });

    it('goes on showing it when another card of the task is answered', async () => {
      // Arrange
      const slow = later<RuleReviewVerdict>();
      const desked = await office({ verdict: ASK });
      const first = desked.permissions.ask('task-1', REQUEST, INPUT);
      await flush();
      desked.check.mockReturnValueOnce(slow.promise);
      void desked.permissions.ask('task-1', REQUEST, INPUT);
      await flush();

      // Act
      desked.permissions.answer('task-1', desked.card()!.id, 'ok');
      await first;

      // Assert
      expect(desked.now().checkingRules).toBe(true);
    });

    it.each<[string, (permissions: PermissionDesk) => void]>([
      ['a Stop', (permissions) => permissions.cancel('task-1')],
      ['the turn’s end', (permissions) => permissions.turnEnded('task-1')],
      ['its session being given up', (permissions) => permissions.withdrawBeforeSession('task-1')],
      ['a Stop before its turn', (permissions) => permissions.abortChecks('task-1')],
      ['another start of the task', (permissions) => permissions.startBegins('task-1')],
    ])('allows nothing and leaves no card after %s', async (_case, stop) => {
      // Arrange
      const slow = later<RuleReviewVerdict>();
      const desked = await office();
      desked.check.mockReturnValueOnce(slow.promise);
      const asking = desked.permissions.ask('task-1', REQUEST, INPUT);
      await flush();

      // Act
      stop(desked.permissions);
      slow.settle(NONE);

      // Assert
      expect({
        decision: await asking,
        signal: desked.check.mock.calls[0]![3].aborted,
        card: desked.card(),
        checking: desked.now().checkingRules,
        entries: await desked.entries(),
      }).toEqual({
        decision: { outcome: 'cancelled' },
        signal: true,
        card: undefined,
        checking: undefined,
        entries: [expect.objectContaining({ title: 'Publish', outcome: 'cancelled' })],
      });
    });

    it('allows nothing when the task ended during the check without a Stop reaching the desk', async () => {
      // Arrange
      const slow = later<RuleReviewVerdict>();
      const desked = await office();
      desked.check.mockReturnValueOnce(slow.promise);
      const asking = desked.permissions.ask('task-1', REQUEST, INPUT);
      await flush();

      // Act
      desked.journal.save({ ...desked.now(), status: 'closed' });
      slow.settle(NONE);

      // Assert
      expect([await asking, desked.card()]).toEqual([{ outcome: 'cancelled' }, undefined]);
    });

    it('lets the reviewer forget a task once it is closed', async () => {
      // Arrange
      const desked = await office();

      // Act
      desked.journal.save({ ...desked.now(), status: 'closed' });

      // Assert
      expect(desked.forget.mock.calls).toEqual([['task-1']]);
    });
  });

  describe('error handling, a task started again while a request of the earlier start waits', () => {
    it('refuses it, with no rule in your own words', async () => {
      // Arrange
      const slow = later<undefined>();
      const desked = await office({ noRules: true, allowed: () => slow.promise });
      const asking = desked.permissions.ask('task-1', REQUEST, 'none');
      await flush();

      // Act
      desked.permissions.startBegins('task-1');
      slow.settle(undefined);

      // Assert
      expect([await asking, await desked.entries()]).toEqual([{ outcome: 'cancelled' }, []]);
    });

    it('starts no command of it', async () => {
      // Arrange
      const slow = later<undefined>();
      const desked = await office({ noRules: true, allowed: () => slow.promise });
      const starting = desked.permissions.commandToStart('task-1', RUN);
      await flush();

      // Act
      desked.permissions.startBegins('task-1');
      slow.settle(undefined);

      // Assert
      expect(await starting).toEqual(Fail(new CommandNotAllowedFailure('withdrawn')));
    });

    it('checks nothing of it', async () => {
      // Arrange
      const desked = await office();
      const asking = desked.permissions.ask('task-1', REQUEST, INPUT);

      // Act
      desked.permissions.startBegins('task-1');

      // Assert
      expect([await asking, desked.check.mock.calls]).toEqual([{ outcome: 'cancelled' }, []]);
    });
  });

  describe('happy path, a command a harness starts in a terminal', () => {
    it('gives the reviewer the command, its arguments, folder and environment', async () => {
      // Arrange
      const desked = await office();

      // Act
      const started = await desked.permissions.commandToStart('task-1', {
        ...RUN,
        env: { TAG: 'next' },
      });

      // Assert
      expect([started, desked.check.mock.calls[0]?.slice(2, 5)]).toEqual([
        Ok('go'),
        [
          'run',
          expect.any(AbortSignal),
          {
            title: 'npm publish',
            input: {
              command: 'npm',
              args: ['publish'],
              cwd: '/work/orders-api',
              environment: { TAG: 'next' },
            },
            onceOnly: true,
          },
        ],
      ]);
    });

    it('does not start a blocked one, and notes the rule', async () => {
      // Arrange
      const desked = await office({ verdict: BLOCK });

      // Act
      const started = await desked.permissions.commandToStart('task-1', RUN);

      // Assert
      expect([started, await desked.entries()]).toEqual([
        Fail(new CommandNotAllowedFailure('ruled')),
        [expect.objectContaining({ outcome: 'auto-denied', rule: SENTENCE })],
      ]);
    });

    it.each<[string, RuleReviewVerdict]>([
      ['a rule asks', ASK],
      ['the check failed', failed('error')],
    ])(
      'asks the person where %s, though the dial and “Always” allow it',
      async (_case, verdict) => {
        // Arrange
        const desked = await office({ verdict, standing: ALWAYS });
        const starting = desked.permissions.commandToStart('task-1', RUN);
        await flush();
        const shown = desked.card()!;

        // Act
        desked.permissions.answer('task-1', shown.id, shown.options[0]!.id);

        // Assert
        expect([shown.review?.verdict, shown.always, await starting]).toEqual([
          verdict.kind,
          undefined,
          Ok('ask'),
        ]);
      },
    );

    it('does not check again the start the person allowed', async () => {
      // Arrange
      const desked = await office({ verdict: ASK });
      const asking = desked.permissions.ask(
        'task-1',
        { ...REQUEST, starts: { command: 'npm', args: ['publish'] } },
        INPUT,
      );
      await flush();
      desked.permissions.answer('task-1', desked.card()!.id, 'ok');
      await asking;

      // Act
      const started = await desked.permissions.commandToStart('task-1', RUN);

      // Assert
      expect([started, desked.check.mock.calls.length]).toEqual([Ok('ask'), 1]);
    });

    it('starts nothing after a Stop during the check', async () => {
      // Arrange
      const slow = later<RuleReviewVerdict>();
      const desked = await office();
      desked.check.mockReturnValueOnce(slow.promise);
      const starting = desked.permissions.commandToStart('task-1', RUN);
      await flush();

      // Act
      desked.permissions.cancel('task-1');
      slow.settle(NONE);

      // Assert
      expect([await starting, desked.card()]).toEqual([
        Fail(new CommandNotAllowedFailure('withdrawn')),
        undefined,
      ]);
    });
  });

  describe('happy path, what a request is about changes while it is checked', () => {
    const screen = (text: string): ReviewInput => ({ title: 'Send', input: { screen: text } });

    it('checks it once when nothing changed', async () => {
      // Arrange
      const desked = await office();

      // Act
      await desked.permissions.ask('task-1', REQUEST, screen('a'), () => screen('a'));

      // Assert
      expect(desked.check).toHaveBeenCalledTimes(1);
    });

    it('checks what is there now, and lets it go once it holds still', async () => {
      // Arrange
      const desked = await office();

      // Act
      const decision = await desked.permissions.ask('task-1', REQUEST, screen('a'), () =>
        screen('b'),
      );

      // Assert
      expect([decision, desked.check.mock.calls.map((call) => call[4])]).toEqual([
        { outcome: 'selected', optionId: 'ok' },
        [screen('a'), screen('b')],
      ]);
    });

    it('asks the person when it keeps changing', async () => {
      // Arrange
      const desked = await office();
      let looks = 0;

      // Act
      const decided = await desked.outcome(
        desked.permissions.ask('task-1', REQUEST, screen('a'), () => screen(`${++looks}`)),
      );

      // Assert
      expect([decided, desked.check.mock.calls.length, desked.card()?.review?.cause]).toEqual([
        'card',
        3,
        'changed',
      ]);
    });

    it('does not look again after a block', async () => {
      // Arrange
      const desked = await office({ verdict: BLOCK });
      const look = vi.fn(() => screen('b'));

      // Act
      await desked.permissions.ask('task-1', REQUEST, screen('a'), look);

      // Assert
      expect(look).not.toHaveBeenCalled();
    });
  });
});
