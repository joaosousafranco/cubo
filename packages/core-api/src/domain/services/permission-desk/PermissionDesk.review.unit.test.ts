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
import { UnknownPermissionOptionFailure } from '../../models/UnknownPermissionOptionFailure';
import type { MachineAddresses } from '../../ports/MachineAddresses';
import type { ActingLog } from '../acting-log/ActingLog';
import type { FloorLead } from '../floor-lead/FloorLead';
import type { RuleReviewer } from '../rule-reviewer/RuleReviewer';
import type { RulesService } from '../rules-service/RulesService';
import type { SpecChangeService } from '../spec-change-service/SpecChangeService';
import { TaskJournal } from '../task-journal/TaskJournal';
import {
  type CommandToStart,
  CUT_UNANSWERABLE,
  MAX_QUEUED_CARDS,
  PermissionDesk,
  QUEUE_FULL_REFUSAL,
  RULE_REFUSAL_TOLD,
  UNREAD_UNANSWERABLE,
  WHOLE_DETAIL_MAX,
} from './PermissionDesk';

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
  /** Whether such rules apply, where that changes during a test. */
  readonly appliesRules?: () => boolean;
  readonly harness?: Harness;
  readonly limit?: { readonly title: string };
  readonly standing?: Rule;
  readonly agentType?: AgentType;
  readonly allowed?: RulesService['allowed'];
  readonly broken?: RulesService['broken'];
};

async function office({
  task = taskAt('go'),
  verdict = NONE,
  noRules,
  appliesRules = () => !noRules,
  harness = aHarness(),
  limit,
  standing,
  agentType,
  allowed = async () => standing,
  broken,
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
  const changes = { version: 0 };
  const rules = mock<RulesService>({
    brokenByValue: () => undefined,
    broken: broken ?? (async () => limit),
    allowed,
  });
  Object.defineProperty(rules, 'version', { get: () => changes.version });
  const permissions = new PermissionDesk(
    journal,
    clock,
    new InMemoryRepository<AgentType>(agentType ? [agentType] : []),
    mock<ActingLog>({ goneAhead: () => undefined }),
    rules,
    models.permissionPolicy,
    models.taskLifecycle,
    mock<SpecChangeService>({ approved: async () => undefined }),
    new OfficeAddresses(mock<MachineAddresses>({ addresses: () => [] })),
    new SequentialIds(),
    mock<FloorLead>({ answerMidTurn }),
    new WrittenOutTexts(),
    models.exactRequests,
    models.requestKinds,
    mock<RuleReviewer>({ applies: appliesRules, check, forget, unjudged }),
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
    /** A rule is added, changed or removed. */
    changeRules: () => {
      changes.version += 1;
    },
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
      const plan = { ...REQUEST, toolKind: 'switch_mode' as const, command: undefined };

      // Act
      void desked.permissions.ask('task-1', plan, { title: 'Plan', input: { plan: 'Ship it' } });
      await flush();

      // Assert
      expect(desked.check).not.toHaveBeenCalled();
    });

    it('checks a change of mode that holds a command, on the row of commands', async () => {
      // Arrange
      const desked = await office({ task: taskAt('go', { planFirst: true }), verdict: BLOCK });

      // Act
      const decided = await desked.outcome(
        desked.permissions.ask('task-1', { ...REQUEST, toolKind: 'switch_mode' }, INPUT),
      );

      // Assert
      expect([decided, desked.check.mock.calls.map((call) => call[2])]).toEqual([
        { outcome: 'selected', optionId: 'no', unasked: RULE_REFUSAL_TOLD },
        ['run'],
      ]);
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
  });

  describe('happy path, a question in a form', () => {
    const question = { ...REQUEST, question: true as const };

    it.each<[string, true | undefined, number]>([
      ['goes to the person alone on a floor with such rules', undefined, 0],
      ['goes to the floor’s director too on a floor with none', true, 1],
    ])('%s', async (_case, noRules, asked) => {
      // Arrange
      const desked = await office({ ...(noRules ? { noRules } : {}) });

      // Act
      void desked.permissions.ask('task-1', question, 'none');
      await flush();

      // Assert
      expect([desked.card()?.question, desked.answerMidTurn.mock.calls.length]).toEqual([
        true,
        asked,
      ]);
    });

    it('takes no answer of the director’s once such a rule is added', async () => {
      // Arrange
      const slow = later<Awaited<ReturnType<FloorLead['answerMidTurn']>>>();
      const rules = { none: true };
      const desked = await office({ appliesRules: () => !rules.none });
      desked.answerMidTurn.mockReturnValueOnce(slow.promise);
      void desked.permissions.ask('task-1', question, 'none');
      await flush();

      // Act
      rules.none = false;
      slow.settle({ kind: 'answered', optionId: 'ok', by: 'Ada' });
      await flush();

      // Assert
      expect(desked.card()?.question).toBe(true);
    });
  });

  describe('happy path, a harness asking to use a web tool', () => {
    it.each<[string, ReviewInput]>([
      [
        'the test browser’s click',
        { title: 'Click', tool: 'mcp__browser__browser_click', input: { element: 'Pay' } },
      ],
      [
        'typing into a page under the office’s name',
        { title: 'Type', tool: 'mcp__cubo__web_type', input: { ref: 1, text: 'made-up' } },
      ],
    ])('asks the person, and no model, for %s', async (_case, input) => {
      // Arrange
      const desked = await office();

      // Act
      const decided = await desked.outcome(
        desked.permissions.ask('task-1', { ...REQUEST, command: undefined }, input),
      );

      // Assert
      expect([decided, desked.card()?.review?.cause, desked.check.mock.calls]).toEqual([
        'card',
        'web-action',
        [],
      ]);
    });

    it('holds it where the harness calls it reading', async () => {
      // Arrange
      const desked = await office();
      const read = { ...REQUEST, toolKind: 'read' as const, command: undefined };

      // Act
      const decided = await desked.outcome(
        desked.permissions.ask('task-1', read, {
          title: 'Evaluate',
          tool: 'mcp__browser__browser_evaluate',
          input: {},
        }),
      );

      // Assert
      expect([decided, desked.card()?.review?.cause]).toEqual(['card', 'web-action']);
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

    it('says which model was asked last when it keeps changing', async () => {
      // Arrange
      const desked = await office({
        verdict: { kind: 'none', review: review({ model: 'small-1', ms: 700 }) },
      });
      let looks = 0;

      // Act
      await desked.outcome(
        desked.permissions.ask('task-1', REQUEST, screen('a'), () => screen(`${++looks}`)),
      );

      // Assert
      expect(desked.unjudged.mock.calls.map((call) => call.slice(1))).toEqual([
        ['changed', review({ model: 'small-1', ms: 700 })],
      ]);
    });

    it('says which model was asked where a password is asked for by the next look', async () => {
      // Arrange
      const first = review({ model: 'small-1', ms: 700 });
      const desked = await office({ verdict: { kind: 'none', review: first } });
      const prompt: ReviewInput = { title: 'Send', input: { screen: 'Password:', keys: 'typed' } };

      // Act
      await desked.outcome(desked.permissions.ask('task-1', REQUEST, screen('a'), () => prompt));

      // Assert
      expect(desked.unjudged.mock.calls.map((call) => call.slice(1))).toEqual([
        ['password', first],
      ]);
    });

    it.each<[string, ReviewInput, string]>([
      [
        'asks for a password',
        { title: 'Send', input: { screen: 'Password:', keys: 'typed' } },
        'password',
      ],
      ['acts on a web page', { title: 'Click', tool: 'web_click' }, 'web-action'],
    ])(
      'asks the person, and no model again, when what is there now %s',
      async (_case, now, cause) => {
        // Arrange
        const desked = await office();

        // Act
        const decided = await desked.outcome(
          desked.permissions.ask('task-1', REQUEST, screen('a'), () => now),
        );

        // Assert
        expect([decided, desked.check.mock.calls.length, desked.card()?.review?.cause]).toEqual([
          'card',
          1,
          cause,
        ]);
      },
    );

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

  describe('happy path, what the check leaves on a request that goes ahead or waits', () => {
    const byTitle: RulesService['allowed'] = async (_task, { title, asAsked }) =>
      asAsked && asAsked.title !== title ? undefined : { ...ALWAYS, kind: 'allow' };
    const retitled = { ...REQUEST, asAsked: { title: 'npm publish' } };

    it('keeps the check on the entry of a request allowed on its own', async () => {
      // Arrange
      const desked = await office();

      // Act
      await desked.permissions.ask('task-1', REQUEST, INPUT);

      // Assert
      expect(await desked.entries()).toEqual([
        expect.objectContaining({ outcome: 'auto-allowed', review: review() }),
      ]);
    });

    it.each<[string, RuleReviewVerdict, true | undefined]>([
      ['offers “Always” where no rule applies', NONE, true],
      ['offers no “Always” where a rule asks', ASK, undefined],
      ['offers no “Always” where the check failed', failed('error'), undefined],
    ])('%s', async (_case, verdict, always) => {
      // Arrange
      const desked = await office({ task: taskAt('ask'), verdict });

      // Act
      await desked.outcome(
        desked.permissions.ask(
          'task-1',
          { ...REQUEST, title: 'ls' },
          { title: 'ls', input: { command: 'ls' } },
        ),
      );

      // Assert
      expect(desked.card()?.always).toBe(always);
    });

    it.each<[string, RuleReviewVerdict, true | undefined]>([
      ['says a rule covers it but for its title where no rule applies', NONE, true],
      ['says nothing of a title where the check asks', ASK, undefined],
    ])('%s', async (_case, verdict, otherTitle) => {
      // Arrange
      const desked = await office({ task: taskAt('ask'), verdict, allowed: byTitle });

      // Act
      await desked.outcome(desked.permissions.ask('task-1', retitled, INPUT));

      // Assert
      expect(desked.card()?.otherTitle).toBe(otherTitle);
    });

    const CUT = {
      ...REQUEST,
      command: 'npm test && ls',
      detail: 'Runs the…',
      detailCut: 9,
      wholeDetail: 'Runs the tests.\u202E',
    };
    const notFullyChecked: RuleReviewVerdict = {
      kind: 'failed',
      review: review({ verdict: 'failed', cause: 'error', unchecked: [SENTENCE] }),
    };

    it('shows all the command and text of a request that block rules were not fully checked for', async () => {
      // Arrange
      const desked = await office({ verdict: notFullyChecked });

      // Act
      await desked.outcome(desked.permissions.ask('task-1', CUT, INPUT));

      // Assert
      expect(desked.card()).toMatchObject({
        detail: 'npm test && ls\n\nRuns the tests.\\u202e',
      });
      expect(desked.card()).not.toHaveProperty('detailCut');
      expect(desked.card()).not.toHaveProperty('wholeDetail');
    });

    it.each<[string, object, string | undefined]>([
      [
        'says the command once where the text holds it',
        { command: 'tests' },
        'Runs the tests.\\u202e',
      ],
      [
        'keeps the text as it is where nothing was cut and no command is named',
        { command: undefined, detailCut: undefined, wholeDetail: undefined },
        'Runs the…',
      ],
      [
        'adds nothing where there is neither',
        { command: undefined, detail: undefined, detailCut: undefined, wholeDetail: undefined },
        undefined,
      ],
    ])('%s', async (_case, change, detail) => {
      // Arrange
      const desked = await office({ verdict: notFullyChecked });

      // Act
      await desked.outcome(desked.permissions.ask('task-1', { ...CUT, ...change }, INPUT));

      // Assert
      expect(desked.card()?.detail).toBe(detail);
    });

    const HALF = WHOLE_DETAIL_MAX / 2;
    const long = (length: number) => `START${'x'.repeat(length - 8)}END`;
    const asked = (detail: string) => ({
      ...CUT,
      command: undefined,
      wholeDetail: detail,
    });

    it('shows both ends of a text longer than a card holds, and says how much of its middle is left out', async () => {
      // Arrange
      const desked = await office({ verdict: notFullyChecked });
      const whole = long(WHOLE_DETAIL_MAX + 12_345);

      // Act
      await desked.outcome(desked.permissions.ask('task-1', asked(whole), INPUT));

      // Assert
      const card = desked.card()!;
      expect(card.detail).toBe(`${whole.slice(0, HALF)}${whole.slice(-HALF)}`);
      expect(card).toMatchObject({ detailCut: 12_345, detailCutAt: HALF });
    });

    it('keeps a text of just the length a card holds whole', async () => {
      // Arrange
      const desked = await office({ verdict: notFullyChecked });

      // Act
      await desked.outcome(desked.permissions.ask('task-1', asked(long(WHOLE_DETAIL_MAX)), INPUT));

      // Assert
      expect(desked.card()?.detail).toBe(long(WHOLE_DETAIL_MAX));
      expect(desked.card()).not.toHaveProperty('detailCut');
      expect(desked.card()).not.toHaveProperty('detailCutAt');
    });

    it('counts the title it puts in the text, and what is written out, within the length a card holds', async () => {
      // Arrange
      const desked = await office({ verdict: notFullyChecked });
      const title = 'T'.repeat(WHOLE_DETAIL_MAX);

      // Act
      await desked.outcome(
        desked.permissions.ask('task-1', { ...asked('\u202E the end'), title }, INPUT),
      );

      // Assert
      const card = desked.card()!;
      expect(card.detail).toHaveLength(WHOLE_DETAIL_MAX);
      expect(card.detail!.endsWith('\\u202e the end')).toBe(true);
      expect(card.detailCut).toBe(`${title}\n\n\\u202e the end`.length - WHOLE_DETAIL_MAX);
    });

    it('puts the command first where the middle of a text that says it is left out', async () => {
      // Arrange
      const desked = await office({ verdict: notFullyChecked });
      const filler = 'x'.repeat(HALF);
      const whole = `${filler}rm the-lot${filler}`;

      // Act
      await desked.outcome(
        desked.permissions.ask('task-1', { ...asked(whole), command: 'rm the-lot' }, INPUT),
      );

      // Assert
      expect(desked.card()?.detail?.startsWith('rm the-lot\n\nxxx')).toBe(true);
    });

    it.each<[string, string, string]>([
      ['the title put in the text', 'T'.repeat(HALF), ''],
      ['the title, longer than half a card holds', 'T'.repeat(HALF + 10), ''],
      ['what is written out', 'Run it', '\u202E'.repeat(100)],
    ])(
      'puts the command first where %s takes a text past the length',
      async (_case, title, tail) => {
        // Arrange
        const desked = await office({ verdict: notFullyChecked });
        const command = 'rm the-lot';
        const side = 'x'.repeat((WHOLE_DETAIL_MAX - command.length - 200) / 2);

        // Act
        await desked.outcome(
          desked.permissions.ask(
            'task-1',
            { ...asked(`${side}${command}${side}${tail}`), command, title },
            INPUT,
          ),
        );

        // Assert
        expect(desked.card()?.detailCutAt).toBeDefined();
        expect(desked.card()?.detail?.startsWith(`${command}\n\n`)).toBe(true);
      },
    );

    it('never cuts a character in half', async () => {
      // Arrange
      const desked = await office({ verdict: notFullyChecked });
      const side = 'a'.repeat(HALF - 1);
      const whole = `${side}\u{1F600}${'b'.repeat(10)}\u{1F600}${side}`;

      // Act
      await desked.outcome(desked.permissions.ask('task-1', asked(whole), INPUT));

      // Assert
      expect(desked.card()).toMatchObject({
        detail: `${side}${side}`,
        detailCut: 14,
        detailCutAt: HALF - 1,
      });
    });

    const cutCard = async (options = OPTIONS) => {
      const desked = await office({ verdict: notFullyChecked });
      const request = { ...asked(long(WHOLE_DETAIL_MAX + 1)), options };
      const asking = desked.permissions.ask('task-1', request, INPUT);
      const decided = await desked.outcome(asking);
      return { desked, decided };
    };

    it('offers only to deny a request whose text the card cannot hold', async () => {
      // Act
      const { desked } = await cutCard();

      // Assert
      expect(desked.card()?.options.map((option) => option.id)).toEqual(['no']);
    });

    it('takes no answer that allows a cut card, however it is sent, and still takes a refusal', async () => {
      // Arrange
      const { desked } = await cutCard();
      const { id } = desked.card()!;

      // Act
      const allowed = desked.permissions.answer('task-1', id, 'ok');
      const waiting = desked.card()?.id;
      const denied = desked.permissions.answer('task-1', id, 'no');

      // Assert
      expect([allowed, waiting, denied]).toEqual([
        Fail(new UnknownPermissionOptionFailure('ok')),
        id,
        Ok(undefined),
      ]);
    });

    it('refuses a request too long to show that offers no way to deny it, and says why', async () => {
      // Act
      const { desked, decided } = await cutCard(OPTIONS.slice(0, 1));

      // Assert
      expect([decided, desked.card()]).toEqual([{ outcome: 'cancelled' }, undefined]);
      expect(await desked.entries()).toEqual([
        expect.objectContaining({ outcome: 'auto-denied', rule: CUT_UNANSWERABLE }),
      ]);
    });

    const unreadCard = async (given: Given = { verdict: notFullyChecked }, options = OPTIONS) => {
      const desked = await office(given);
      const request = { ...REQUEST, partlyUnread: true as const, options };
      const decided = await desked.outcome(desked.permissions.ask('task-1', request, INPUT));
      return { desked, decided };
    };

    it('offers only to deny a request not read in full, and takes no answer that allows it', async () => {
      // Arrange
      const { desked } = await unreadCard();
      const { id, options } = desked.card()!;

      // Act
      const allowed = desked.permissions.answer('task-1', id, 'ok');
      const denied = desked.permissions.answer('task-1', id, 'no');

      // Assert
      expect([options.map((option) => option.id), allowed, denied]).toEqual([
        ['no'],
        Fail(new UnknownPermissionOptionFailure('ok')),
        Ok(undefined),
      ]);
    });

    it('refuses a request not read in full that offers no way to deny it, and says why', async () => {
      // Act
      const { desked, decided } = await unreadCard(undefined, OPTIONS.slice(0, 1));

      // Assert
      expect([decided, desked.card()]).toEqual([{ outcome: 'cancelled' }, undefined]);
      expect(await desked.entries()).toEqual([
        expect.objectContaining({ outcome: 'auto-denied', rule: UNREAD_UNANSWERABLE }),
      ]);
    });

    it.each<[string, Given]>([
      ['no rule that blocks went unchecked', { verdict: failed('missing') }],
      ['there are no such rules', { noRules: true, task: taskAt('ask') }],
    ])('still offers to allow a request not read in full where %s', async (_case, given) => {
      // Act
      const { desked } = await unreadCard(given);

      // Assert
      expect(desked.card()?.options.map((option) => option.id)).toEqual(['ok', 'no']);
    });

    it('leaves the card cut where no block rule went unchecked', async () => {
      // Arrange
      const desked = await office({ verdict: failed('error') });

      // Act
      await desked.outcome(desked.permissions.ask('task-1', CUT, INPUT));

      // Assert
      expect(desked.card()).toMatchObject({ detail: 'Runs the…', detailCut: 9 });
      expect(desked.card()).not.toHaveProperty('wholeDetail');
    });

    it('keeps the check on a refusal for a full line', async () => {
      // Arrange
      const desked = await office({ verdict: ASK });
      for (let card = 0; card <= MAX_QUEUED_CARDS; card += 1)
        await desked.outcome(desked.permissions.ask('task-1', REQUEST, INPUT));

      // Act
      await desked.permissions.ask('task-1', REQUEST, INPUT);

      // Assert
      expect(await desked.entries()).toEqual([
        expect.objectContaining({
          outcome: 'auto-denied',
          rule: QUEUE_FULL_REFUSAL,
          review: ASK.kind === 'ask' ? ASK.review : undefined,
          reviewRule: SENTENCE,
        }),
      ]);
    });
  });

  describe('error handling, a turn that changes while a request of the earlier one is read', () => {
    const changes: readonly [string, (desk: PermissionDesk) => void][] = [
      ['a new turn starts', (desk) => desk.turnStarted('task-1')],
      ['the turn ends', (desk) => desk.turnEnded('task-1')],
      [
        'it is cancelled and another starts',
        (desk) => {
          desk.cancel('task-1');
          desk.turnStarted('task-1');
        },
      ],
    ];

    it.each(changes)('checks and shows nothing of it once %s', async (_case, change) => {
      // Arrange
      const slow = later<undefined>();
      const desked = await office({ broken: () => slow.promise });
      const asking = desked.permissions.ask('task-1', REQUEST, INPUT);
      await flush();

      // Act
      change(desked.permissions);
      slow.settle(undefined);

      // Assert
      expect([await asking, desked.check.mock.calls, desked.card()]).toEqual([
        { outcome: 'cancelled' },
        [],
        undefined,
      ]);
    });

    it.each(changes)(
      'allows nothing of it once %s after its check, while the rules are read',
      async (_case, change) => {
        // Arrange
        const slow = later<undefined>();
        const desked = await office({ allowed: () => slow.promise });
        const asking = desked.permissions.ask('task-1', REQUEST, INPUT);
        await flush();

        // Act
        change(desked.permissions);
        slow.settle(undefined);

        // Assert
        expect([await asking, desked.card()]).toEqual([{ outcome: 'cancelled' }, undefined]);
      },
    );

    it.each(changes)('starts no command of it once %s', async (_case, change) => {
      // Arrange
      const slow = later<undefined>();
      const desked = await office({ allowed: () => slow.promise });
      const starting = desked.permissions.commandToStart('task-1', RUN);
      await flush();

      // Act
      change(desked.permissions);
      slow.settle(undefined);

      // Assert
      expect(await starting).toEqual(Fail(new CommandNotAllowedFailure('withdrawn')));
    });

    it('still shows it where no rule is written in the person’s own words', async () => {
      // Arrange
      const slow = later<undefined>();
      const desked = await office({
        task: taskAt('ask'),
        noRules: true,
        broken: () => slow.promise,
      });
      const asking = desked.permissions.ask('task-1', REQUEST, INPUT);
      await flush();

      // Act
      desked.permissions.turnStarted('task-1');
      slow.settle(undefined);

      // Assert
      expect(await desked.outcome(asking)).toBe('card');
    });
  });

  describe('error handling, a task closed or removed while a request of it is checked', () => {
    it('stops the check of a closed task, and lists it', async () => {
      // Arrange
      const slow = later<RuleReviewVerdict>();
      const desked = await office();
      desked.check.mockReturnValueOnce(slow.promise);
      const asking = desked.permissions.ask('task-1', REQUEST, INPUT);
      await flush();

      // Act
      desked.journal.save({ ...desked.now(), status: 'closed' });
      const stopped = desked.check.mock.calls[0]![3].aborted;
      slow.settle(failed('cancelled'));

      // Assert
      expect([stopped, await asking, desked.now().checkingRules]).toEqual([
        true,
        { outcome: 'cancelled' },
        undefined,
      ]);
    });

    it('lets go of the count of turns of a closed task', async () => {
      // Arrange
      const desked = await office();
      desked.permissions.turnStarted('task-1');

      // Act
      desked.journal.save({ ...desked.now(), status: 'closed' });

      // Assert
      expect(desked.permissions['turns'].has('task-1')).toBe(false);
    });

    it('answers a request of a removed task as cancelled', async () => {
      // Arrange
      const slow = later<RuleReviewVerdict>();
      const desked = await office();
      desked.check.mockReturnValueOnce(slow.promise);
      const asking = desked.permissions.ask('task-1', REQUEST, INPUT);
      await flush();

      // Act
      desked.journal.remove('task-1');
      slow.settle(NONE);

      // Assert
      expect(await asking).toEqual({ outcome: 'cancelled' });
    });

    it('keeps what a stopped check cost on its entry', async () => {
      // Arrange
      const slow = later<RuleReviewVerdict>();
      const desked = await office();
      desked.check.mockReturnValueOnce(slow.promise);
      const asking = desked.permissions.ask('task-1', REQUEST, INPUT);
      await flush();
      const cost = review({
        verdict: 'failed',
        cause: 'cancelled',
        ms: 900,
        checks: { used: 1, limit: 200 },
      });

      // Act
      desked.permissions.cancel('task-1');
      slow.settle({ kind: 'failed', review: cost });
      await asking;

      // Assert
      expect(await desked.entries()).toEqual([
        expect.objectContaining({ outcome: 'cancelled', review: cost }),
      ]);
    });
  });

  describe('error handling, a check stopped after the last rule went', () => {
    it('lists the request with no check on its entry', async () => {
      // Arrange
      const slow = later<RuleReviewVerdict>();
      const desked = await office();
      desked.check.mockReturnValueOnce(slow.promise);
      const asking = desked.permissions.ask('task-1', REQUEST, INPUT);
      await flush();

      // Act
      desked.permissions.cancel('task-1');
      slow.settle({ kind: 'off' });
      await asking;

      // Assert
      expect(await desked.entries()).toEqual([
        expect.not.objectContaining({ review: expect.anything() }),
      ]);
    });
  });

  describe('happy path, a pass to start a command once the rules change', () => {
    const request = { ...REQUEST, starts: { command: 'npm', args: ['publish'] } };
    const exact: Rule = { ...ALWAYS, kind: 'exact' };

    it('checks again a start that “Always” passed under other rules', async () => {
      // Arrange
      const desked = await office({ standing: exact });
      await desked.permissions.ask('task-1', request, INPUT);

      // Act
      desked.changeRules();
      await desked.permissions.commandToStart('task-1', RUN);

      // Assert
      expect(desked.check).toHaveBeenCalledTimes(2);
    });

    it('checks again a start the person allowed before the rules changed', async () => {
      // Arrange
      const desked = await office({ verdict: ASK });
      const asking = desked.permissions.ask('task-1', request, INPUT);
      await flush();
      desked.permissions.answer('task-1', desked.card()!.id, 'ok');
      await asking;

      // Act
      desked.changeRules();
      void desked.permissions.commandToStart('task-1', RUN);
      await flush();

      // Assert
      expect([desked.check.mock.calls.length, desked.card()?.review?.verdict]).toEqual([2, 'ask']);
    });

    it('gives no pass under rules that changed while the request was checked', async () => {
      // Arrange
      const slow = later<undefined>();
      const desked = await office({ allowed: () => slow.promise });
      const asking = desked.permissions.ask('task-1', request, INPUT);
      await flush();

      // Act
      desked.changeRules();
      slow.settle(undefined);
      await asking;
      await desked.permissions.commandToStart('task-1', RUN);

      // Assert
      expect(desked.check).toHaveBeenCalledTimes(2);
    });

    it('keeps the pass where no rule is written in the person’s own words', async () => {
      // Arrange
      const desked = await office({ task: taskAt('ask'), noRules: true });
      const asking = desked.permissions.ask('task-1', request, INPUT);
      await flush();
      desked.permissions.answer('task-1', desked.card()!.id, 'ok');
      await asking;

      // Act
      desked.changeRules();
      const started = await desked.permissions.commandToStart('task-1', RUN);

      // Assert
      expect(started).toEqual(Ok('ask'));
    });
  });

  describe('happy path, the start of a command that was just checked and no rule applied', () => {
    const request = { ...REQUEST, starts: { command: 'npm', args: ['publish'] } };

    /** A task whose dial asks: the card is answered with a refusal, so no pass of the person’s is given. */
    async function refused(
      given: Given = {},
      asked: Parameters<PermissionDesk['ask']>[1] = request,
    ) {
      const desked = await office({ task: taskAt('ask'), ...given });
      const asking = desked.permissions.ask('task-1', asked, INPUT);
      await flush();
      desked.permissions.answer('task-1', desked.card()!.id, 'no');
      await asking;
      return desked;
    }
    const start = async (desked: Awaited<ReturnType<typeof office>>) => {
      void desked.permissions.commandToStart('task-1', RUN);
      await flush();
    };

    it('is not checked again, though the dial still asks', async () => {
      // Arrange
      const desked = await refused();

      // Act
      await start(desked);

      // Assert
      expect([desked.check.mock.calls.length, desked.card()?.title]).toEqual([1, 'npm publish']);
    });

    it('starts at once where the dial lets it', async () => {
      // Arrange
      const desked = await office({ task: taskAt('go') });
      await desked.permissions.ask('task-1', request, INPUT);

      // Act
      const started = await desked.permissions.commandToStart('task-1', RUN);

      // Assert
      expect([started, desked.check.mock.calls.length]).toEqual([Ok('go'), 1]);
    });

    it('is checked again the second time', async () => {
      // Arrange
      const desked = await office({ task: taskAt('go') });
      await desked.permissions.ask('task-1', request, INPUT);
      await desked.permissions.commandToStart('task-1', RUN);

      // Act
      await start(desked);

      // Assert
      expect(desked.check).toHaveBeenCalledTimes(2);
    });

    it.each<[string, (desked: Awaited<ReturnType<typeof office>>) => void]>([
      ['the rules changed', (desked) => desked.changeRules()],
      ['a new turn started', (desked) => desked.permissions.turnStarted('task-1')],
      ['the turn ended', (desked) => desked.permissions.turnEnded('task-1')],
      [
        'the turn was cancelled',
        (desked) => {
          desked.permissions.cancel('task-1');
          desked.permissions.startBegins('task-1');
        },
      ],
    ])('is checked again once %s', async (_case, change) => {
      // Arrange
      const desked = await refused();

      // Act
      change(desked);
      await start(desked);

      // Assert
      expect(desked.check).toHaveBeenCalledTimes(2);
    });

    it('is checked again once the person’s pass for it was spent', async () => {
      // Arrange
      const desked = await office({ task: taskAt('ask') });
      const asking = desked.permissions.ask('task-1', request, INPUT);
      await flush();
      desked.permissions.answer('task-1', desked.card()!.id, 'ok');
      await asking;
      await desked.permissions.commandToStart('task-1', RUN);

      // Act
      await start(desked);

      // Assert
      expect(desked.check).toHaveBeenCalledTimes(2);
    });

    it('is checked again when the request was not read whole', async () => {
      // Arrange
      const desked = await refused({}, { ...request, partlyUnread: true as const });

      // Act
      await start(desked);

      // Assert
      expect(desked.check).toHaveBeenCalledTimes(2);
    });
  });

  describe('happy path, the folder a request would run in', () => {
    const FOLDER = '/work/orders-api';
    const sentTo = (desked: Awaited<ReturnType<typeof office>>) => desked.check.mock.calls[0]![4];

    it.each<[string, Parameters<PermissionDesk['ask']>[1], string]>([
      ['the task’s, where the request names none', REQUEST, FOLDER],
      [
        'the one its command would start in',
        { ...REQUEST, starts: { command: 'ls', args: [], cwd: '/work/other' } },
        '/work/other',
      ],
    ])('tells the reviewer %s', async (_case, request, folder) => {
      // Arrange
      const desked = await office();
      desked.permissions.worksIn('task-1', FOLDER);

      // Act
      await desked.permissions.ask('task-1', request, INPUT);

      // Assert
      expect(sentTo(desked)).toEqual({ ...INPUT, folder });
    });

    it('adds none to a request that names one', async () => {
      // Arrange
      const desked = await office();
      desked.permissions.worksIn('task-1', FOLDER);
      const named = { ...INPUT, input: { command: 'ls', cwd: '/work/other' } };

      // Act
      await desked.permissions.ask('task-1', REQUEST, named);

      // Assert
      expect(sentTo(desked)).toEqual(named);
    });

    it.each<[string, unknown]>([
      ['nothing', null],
      ['an empty text', ''],
      ['a path from somewhere else', '.'],
    ])('tells it the folder where the one given is %s', async (_case, cwd) => {
      // Arrange
      const desked = await office();
      desked.permissions.worksIn('task-1', FOLDER);
      const named = { ...INPUT, input: { command: 'ls', cwd } };

      // Act
      await desked.permissions.ask('task-1', REQUEST, named);

      // Assert
      expect(sentTo(desked)).toEqual({ ...named, folder: FOLDER });
    });

    it('says none of what acts on something already open, which may have moved', async () => {
      // Arrange
      const desked = await office();
      desked.permissions.worksIn('task-1', FOLDER);
      const live = { ...INPUT, onceOnly: true as const };

      // Act
      await desked.permissions.ask('task-1', REQUEST, live);

      // Assert
      expect(sentTo(desked)).toEqual(live);
    });

    it('tells it of a command about to start, whose decision is for that once', async () => {
      // Arrange
      const desked = await office();
      desked.permissions.worksIn('task-1', FOLDER);
      const once = { ...INPUT, onceOnly: true as const };
      const starting = { ...REQUEST, starts: { command: 'ls', args: [] } };

      // Act
      await desked.permissions.ask('task-1', starting, once);

      // Assert
      expect(sentTo(desked)).toEqual({ ...once, folder: FOLDER });
    });

    it('tells it again when what the request is about is read anew', async () => {
      // Arrange
      const desked = await office();
      desked.permissions.worksIn('task-1', FOLDER);

      // Act
      await desked.permissions.ask('task-1', REQUEST, INPUT, () => ({ title: 'Now', input: 'ls' }));

      // Assert
      expect(desked.check.mock.calls.at(-1)![4]).toMatchObject({ folder: FOLDER });
    });

    it('lets go of the folder of a closed task', async () => {
      // Arrange
      const desked = await office();
      desked.permissions.worksIn('task-1', FOLDER);

      // Act
      desked.journal.save({ ...desked.now(), status: 'closed' });

      // Assert
      expect(desked.permissions['folders'].has('task-1')).toBe(false);
    });
  });
});
