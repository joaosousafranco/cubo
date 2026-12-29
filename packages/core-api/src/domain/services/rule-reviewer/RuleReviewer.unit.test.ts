import type { ActionKind } from '@cubo/contract/kernel/Autonomy';
import type { TurnTokens } from '@cubo/contract/kernel/Tokens';
import { Fail, mock, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { aFloor, aHarness, aTask } from '../../../../test/builders';
import { FakeAgentRuntime } from '../../../../test/FakeAgentRuntime';
import { FakeScratchSpace } from '../../../../test/FakeScratchSpace';
import { FixedSettings } from '../../../../test/FixedSettings';
import { InMemoryRepository } from '../../../../test/InMemoryRepository';
import { InMemoryTranscriptStore } from '../../../../test/InMemoryTranscriptStore';
import { InMemoryUsageStore } from '../../../../test/InMemoryUsageStore';
import { TestModels } from '../../../../test/TestModels';
import { flush } from '../../../../test/TestOffice';
import {
  FakeFolders,
  FixedClock,
  ReadableDigest,
  RecordingEvents,
  SequentialIds,
} from '../../../../test/TestSystem';
import type { Floor } from '../../models/Floor';
import type { Harness } from '../../models/Harness';
import { HarnessAuthenticationFailure } from '../../models/HarnessAuthenticationFailure';
import { OfficeAddresses } from '../../models/OfficeAddresses';
import { OracleFailure } from '../../models/OracleFailure';
import type { ReviewInput } from '../../models/ReviewInput';
import type { Rule } from '../../models/Rule';
import {
  MAX_CHECKS_AT_ONCE,
  MAX_REVIEW_INPUT,
  MAX_REVIEW_NESTING,
  MAX_REVIEW_VALUES,
  REVIEW_TIMEOUT_MS,
  TASK_REVIEW_BUDGET,
} from '../../models/RuleReviewPolicy';
import { StorageFailure } from '../../models/StorageFailure';
import type { PermissionRequest, Task } from '../../models/Task';
import { UncheckedRequests } from '../../models/UncheckedRequests';
import type { MachineAddresses } from '../../ports/MachineAddresses';
import type { OfficeSecrets } from '../../ports/OfficeSecrets';
import type { SecurityLog } from '../../ports/SecurityLog';
import type { TextDigest } from '../../ports/System';
import {
  OfficeOracle,
  type OracleAnswer,
  type OracleAskFailure,
} from '../office-oracle/OfficeOracle';
import { RulesService } from '../rules-service/RulesService';
import { TaskJournal } from '../task-journal/TaskJournal';
import { UsageLedger } from '../usage-ledger/UsageLedger';
import { RuleReviewer } from './RuleReviewer';

/** A full text the office can judge. */
const LS: ReviewInput = { title: 'List', input: { command: 'ls' } };

/** An office that checks rules written as sentences, so it takes them. */
class EnforcingRulesService extends RulesService {
  protected override readonly sentenceRulesEnforced = true;
}

const models = new TestModels();
const START = '2026-12-27T10:00:00.000Z';
const LATER = '2026-12-27T10:00:02.400Z';
const ASK_RULE = 'Ask me before anything is published';
const BLOCK_RULE = 'Block deleting folders outside the task folder';
const TOKENS: TurnTokens = {
  input: 10,
  output: 40,
  cachedRead: 200,
  cachedWrite: 1000,
  total: 1250,
};

type Answered = Result<OracleAnswer, OracleAskFailure>;

const answered = (rules: string[], overrides: Partial<OracleAnswer> = {}): Answered =>
  Ok({
    text: JSON.stringify({ rules, unclear: false, reason: 'It publishes.' }),
    tokens: TOKENS,
    modelId: 'sonnet',
    ms: 1,
    ...overrides,
  });

const aRequest = (overrides: Partial<PermissionRequest> = {}): PermissionRequest => ({
  id: 'req-1',
  title: 'npm publish',
  toolKind: 'execute',
  detail: 'npm publish --access public',
  options: [],
  requestedAt: START,
  ...overrides,
});

const inputOf = (command: string): ReviewInput => ({ title: command, input: { command } });

/** The full text of a request, saying what its title and detail do. */
const fullOf = ({ title, detail }: PermissionRequest): ReviewInput => ({
  title,
  input: { command: detail },
});

/** What a check that asked the model says of who judged it, and that it was the task's first. */
const JUDGED = { harnessId: 'claude-code', checks: { used: 1, limit: TASK_REVIEW_BUDGET } };

const SPENT = { used: TASK_REVIEW_BUDGET, limit: TASK_REVIEW_BUDGET };
/** A check refused for want of budget, under rules of which none blocks. */
const OVER = {
  kind: 'failed',
  review: { verdict: 'failed', cause: 'budget', ms: 0, checks: SPENT },
};

type Setup = {
  readonly task?: Task;
  /** More tasks the office holds. */
  readonly tasks?: readonly Task[];
  readonly digest?: TextDigest;
  readonly secrets?: Result<readonly string[], StorageFailure>;
  readonly listSecrets?: OfficeSecrets['list'];
  /** The oracle that asks, when not one whose answers the test gives. */
  readonly oracle?: OfficeOracle;
};

async function setup({
  task = aTask(),
  tasks = [],
  digest = new ReadableDigest(),
  secrets,
  listSecrets = async () => secrets ?? Ok([]),
  oracle,
}: Setup = {}) {
  const events = new RecordingEvents();
  const clock = new FixedClock(START);
  const ids = new SequentialIds();
  const rules = new EnforcingRulesService(
    new InMemoryRepository<Rule>(),
    new InMemoryRepository<Floor>([aFloor()]),
    events,
    ids,
    clock,
    models.ruleMatching,
    models.taskLifecycle,
    { isWindows: () => false, isMac: () => false },
    new OfficeAddresses(mock<MachineAddresses>({ addresses: () => [] })),
  );
  const journal = new TaskJournal(
    new InMemoryRepository<Task>([task, ...tasks]),
    new InMemoryTranscriptStore(),
    events,
    clock,
    ids,
    models.taskLifecycle,
    models.agentActivities,
    models.transcript,
  );
  await journal.load();
  const usageStore = new InMemoryUsageStore();
  const usage = new UsageLedger(usageStore, clock, events, models.usageEntries, models.usageReport);
  const askMeasured = vi.fn<OfficeOracle['askMeasured']>(async () => answered([]));
  const reviewer = new RuleReviewer(
    rules,
    models.ruleReviewing,
    oracle ?? mock<OfficeOracle>({ askMeasured }),
    new FixedSettings(),
    mock<OfficeSecrets>({ list: listSecrets }),
    digest,
    ids,
    clock,
    usage,
    journal,
    models.taskLifecycle,
  );
  const addRule = async (text: string, outcome: 'ask' | 'block' = 'ask') => {
    const [rule] = await rules.add({ kind: 'sentence', title: '', text, outcome });
    return rule!;
  };
  const check = (
    request = aRequest(),
    signal = new AbortController().signal,
    input = fullOf(request),
  ) => reviewer.check(task, request, 'network', signal, input);
  return { reviewer, rules, journal, usage, usageStore, askMeasured, clock, addRule, check, task };
}

describe('RuleReviewer', () => {
  describe('happy path, nothing to review', () => {
    it('is off with no sentence rule, without asking a model', async () => {
      // Arrange
      const { check, askMeasured } = await setup();

      // Act
      const verdict = await check();

      // Assert
      expect({ verdict, calls: askMeasured.mock.calls }).toEqual({
        verdict: { kind: 'off' },
        calls: [],
      });
    });

    it('is off when the only rule is switched off, or covers another floor', async () => {
      // Arrange
      const { rules, addRule, check, askMeasured } = await setup({
        task: aTask({ floorId: 'floor-2' }),
      });
      const off = await addRule(ASK_RULE);
      rules.update(off.id, { off: true });
      await rules.add({
        kind: 'sentence',
        title: '',
        text: BLOCK_RULE,
        outcome: 'block',
        floorId: 'floor-1',
      });

      // Act
      const verdict = await check();

      // Assert
      expect({ verdict, calls: askMeasured.mock.calls }).toEqual({
        verdict: { kind: 'off' },
        calls: [],
      });
    });

    it.each<[string, ActionKind | 'plan', Partial<PermissionRequest>]>([
      ['the plan row', 'plan', {}],
      ['a row never reviewed', 'read', {}],
      ['a question to the user', 'network', { question: true }],
    ])('is off for %s', async (_case, row, overrides) => {
      // Arrange
      const { reviewer, addRule, askMeasured, task } = await setup();
      await addRule(ASK_RULE);

      // Act
      const verdict = await reviewer.check(
        task,
        aRequest(overrides),
        row,
        new AbortController().signal,
      );

      // Assert
      expect({ verdict, calls: askMeasured.mock.calls }).toEqual({
        verdict: { kind: 'off' },
        calls: [],
      });
    });
  });

  describe('happy path, a check', () => {
    it('asks the office’s harness in a scratch folder, on the standard tier, in its asking mode', async () => {
      // Arrange
      const { addRule, check, askMeasured } = await setup();
      await addRule(ASK_RULE);
      const signal = new AbortController().signal;

      // Act
      await check(aRequest(), signal);

      // Assert
      expect(askMeasured.mock.calls).toEqual([
        [
          {
            kind: 'rule-review',
            instruction: expect.stringContaining(`r1 (ask): ${ASK_RULE}`),
            harnessId: 'claude-code',
            scratchOnly: true,
            tier: 'standard',
            askingMode: true,
            timeoutMs: REVIEW_TIMEOUT_MS,
            signal: expect.any(AbortSignal),
          },
        ],
      ]);
    });

    it('stops the model when the request is aborted', async () => {
      // Arrange
      const aborting = new AbortController();
      const { addRule, check, askMeasured } = await setup();
      await addRule(ASK_RULE);
      let stopped: boolean | undefined;
      askMeasured.mockImplementation(async ({ signal }) => {
        aborting.abort();
        stopped = signal?.aborted;
        return answered([]);
      });

      // Act
      await check(aRequest(), aborting.signal);

      // Assert
      expect(stopped).toBe(true);
    });

    it('sends the whole of the request and the dial row', async () => {
      // Arrange
      const { addRule, check, askMeasured } = await setup();
      await addRule(ASK_RULE);
      const input: ReviewInput = {
        title: 'Publish the package',
        input: { command: 'npm publish --access public', note: 'n'.repeat(5_000) },
        content: [{ type: 'diff', path: '/work/a.json', oldText: 'was', newText: 'is' }],
        locations: [{ path: '/work/a.json' }],
      };

      // Act
      await check(aRequest(), undefined, input);

      // Assert
      const sent = askMeasured.mock.calls[0]![0].instruction;
      expect(sent).toContain('Kind: execute · Dial row: network\n');
      expect(sent).toContain(`\n${JSON.stringify(input)}\n`);
    });

    it.each<[string, string]>([
      ['title', 'It runs Publish the package now.'],
      ['input', 'It runs npm publish --access public.'],
      ['list of files', 'It edits /work/orders-api/package.json.'],
    ])('keeps no reason that quotes the %s it was sent', async (_case, reason) => {
      // Arrange
      const { addRule, check, askMeasured } = await setup();
      await addRule(ASK_RULE);
      askMeasured.mockResolvedValue(
        answered([], { text: JSON.stringify({ rules: ['r1'], unclear: false, reason }) }),
      );

      // Act
      const verdict = await check(aRequest(), undefined, {
        title: 'Publish the package',
        input: { command: 'npm publish --access public' },
        locations: [{ path: '/work/orders-api/package.json' }],
      });

      // Assert
      expect(verdict).toMatchObject({ kind: 'ask', review: { reasonWithheld: true } });
    });

    it('gives the strictest rule named, with the reason, the model, the time and the tokens', async () => {
      // Arrange
      const { addRule, check, askMeasured, clock } = await setup();
      await addRule(ASK_RULE);
      const block = await addRule(BLOCK_RULE, 'block');
      askMeasured.mockImplementation(async () => {
        clock.set(LATER);
        return answered(['r1', 'r2']);
      });

      // Act
      const verdict = await check();

      // Assert
      expect(verdict).toEqual({
        kind: 'block',
        rule: block,
        review: {
          verdict: 'block',
          reason: 'It publishes.',
          model: 'sonnet',
          ms: 2400,
          tokens: { input: 1210, output: 40 },
          ...JUDGED,
        },
      });
    });

    it('says no rule applies, and leaves out a model and tokens the harness did not give', async () => {
      // Arrange
      const { addRule, check, askMeasured } = await setup();
      await addRule(ASK_RULE);
      askMeasured.mockResolvedValue(answered([], { tokens: undefined, modelId: undefined }));

      // Act
      const verdict = await check();

      // Assert
      expect(verdict).toEqual({
        kind: 'none',
        review: { verdict: 'none', reason: 'It publishes.', ms: 0, ...JUDGED },
      });
    });

    it('hides a secret of the office in what is sent and in the reason', async () => {
      // Arrange
      const { addRule, check, askMeasured } = await setup({ secrets: Ok(['office-secret-1']) });
      await addRule(ASK_RULE);
      askMeasured.mockResolvedValue(
        answered([], {
          text: '{"rules":["r1"],"unclear":false,"reason":"Sends (office-secret-1)."}',
        }),
      );

      // Act
      const verdict = await check(aRequest(), undefined, inputOf('send office-secret-1'));

      // Assert
      expect(askMeasured.mock.calls[0]![0].instruction).not.toContain('office-secret-1');
      expect(verdict).toMatchObject({ kind: 'ask', review: { reason: 'Sends ([hidden]).' } });
    });
  });

  describe('error handling', () => {
    it.each([
      ['timeout', new OracleFailure('too slow', 'timeout')],
      ['cancelled', new OracleFailure('the question was cancelled', 'cancelled')],
      ['sign-in', new HarnessAuthenticationFailure('claude-code', 'sign in')],
      ['error', new OracleFailure('the model gave no answer')],
    ])('fails with the cause %s, never saying no rule applies', async (cause, failure) => {
      // Arrange
      const { addRule, check, askMeasured, clock } = await setup();
      await addRule(ASK_RULE);
      askMeasured.mockImplementation(async () => {
        clock.set(LATER);
        return Fail(failure);
      });

      // Act
      const verdict = await check();

      // Assert
      expect(verdict).toEqual({
        kind: 'failed',
        review: { verdict: 'failed', cause, ms: 2400, ...JUDGED },
      });
    });

    it('fails with the cause error when asking throws', async () => {
      // Arrange
      const { addRule, check, askMeasured } = await setup();
      await addRule(ASK_RULE);
      askMeasured.mockRejectedValue(new Error('no space left'));

      // Act
      const verdict = await check();

      // Assert
      expect(verdict).toEqual({
        kind: 'failed',
        review: { verdict: 'failed', cause: 'error', ms: 0, ...JUDGED },
      });
    });

    it.each<[string, OfficeSecrets['list']]>([
      [
        'the office’s secrets reader throws',
        async () => {
          throw new Error('disk');
        },
      ],
      [
        'the office’s secrets cannot be read',
        async () => Fail(new StorageFailure(new Error('disk'))),
      ],
    ])('sends nothing and fails with the cause error when %s', async (_case, listSecrets) => {
      // Arrange
      const { addRule, check, askMeasured } = await setup({ listSecrets });
      await addRule(ASK_RULE);

      // Act
      const verdict = await check();

      // Assert
      expect({ verdict, calls: askMeasured.mock.calls }).toMatchObject({
        verdict: { kind: 'failed', review: { verdict: 'failed', cause: 'error', ms: 0 } },
        calls: [],
      });
    });

    it('waits for the office’s secrets no longer than the check has, and then sends nothing', async () => {
      // Arrange
      vi.useFakeTimers();
      const { addRule, check, askMeasured } = await setup({
        listSecrets: () => new Promise(() => undefined),
      });
      await addRule(ASK_RULE);
      let settled = false;
      const checking = check().finally(() => {
        settled = true;
      });

      // Act
      await vi.advanceTimersByTimeAsync(REVIEW_TIMEOUT_MS - 1);
      const early = settled;
      await vi.advanceTimersByTimeAsync(1);
      const verdict = await checking;

      // Assert
      vi.useRealTimers();
      expect({ early, verdict, calls: askMeasured.mock.calls }).toMatchObject({
        early: false,
        verdict: { kind: 'failed', review: { cause: 'timeout' } },
        calls: [],
      });
    });

    it.each<[string, boolean, OfficeSecrets['list']]>([
      ['before the check', true, async () => Ok([])],
      ['while the office’s secrets are read', false, () => new Promise(() => undefined)],
      ['just as the office’s secrets are read', false, async () => Ok([])],
    ])('sends nothing when the request is aborted %s', async (_case, before, list) => {
      // Arrange
      const aborting = new AbortController();
      const { addRule, check, askMeasured } = await setup({
        listSecrets: () => {
          aborting.abort();
          return list();
        },
      });
      await addRule(ASK_RULE);
      if (before) aborting.abort();

      // Act
      const verdict = await check(aRequest(), aborting.signal);

      // Assert
      expect({ verdict, calls: askMeasured.mock.calls }).toMatchObject({
        verdict: { kind: 'failed', review: { verdict: 'failed', cause: 'cancelled' } },
        calls: [],
      });
    });

    it('fails as cancelled, with what it cost, when the request is aborted while the model is asked', async () => {
      // Arrange
      const aborting = new AbortController();
      const { addRule, check, askMeasured } = await setup();
      await addRule(ASK_RULE);
      askMeasured.mockImplementation(async () => {
        aborting.abort();
        return answered([]);
      });

      // Act
      const verdict = await check(aRequest(), aborting.signal);

      // Assert
      expect(verdict).toEqual({
        kind: 'failed',
        review: {
          verdict: 'failed',
          cause: 'cancelled',
          model: 'sonnet',
          ms: 0,
          tokens: { input: 1210, output: 40 },
          ...JUDGED,
        },
      });
    });

    it('fails as unreadable, with what it cost, on a reply that cannot be read', async () => {
      // Arrange
      const { addRule, check, askMeasured } = await setup();
      await addRule(ASK_RULE);
      askMeasured.mockResolvedValue(answered([], { text: 'I think it is fine' }));

      // Act
      const verdict = await check();

      // Assert
      expect(verdict).toEqual({
        kind: 'failed',
        review: {
          verdict: 'failed',
          cause: 'unreadable',
          model: 'sonnet',
          ms: 0,
          tokens: { input: 1210, output: 40 },
          ...JUDGED,
        },
      });
    });
  });

  describe('happy path, a decision used again', () => {
    it('asks once for the same request, and marks the second as used again at no cost', async () => {
      // Arrange
      const { addRule, check, askMeasured } = await setup();
      const rule = await addRule(ASK_RULE);
      askMeasured.mockResolvedValue(answered(['r1']));
      await check();

      // Act
      const again = await check(aRequest({ id: 'req-2' }));

      // Assert
      expect({ again, calls: askMeasured.mock.calls.length }).toEqual({
        again: {
          kind: 'ask',
          rule,
          review: {
            verdict: 'ask',
            reason: 'It publishes.',
            model: 'sonnet',
            ms: 0,
            harnessId: 'claude-code',
            cached: true,
          },
        },
        calls: 1,
      });
    });

    it('keeps decisions by the digest of the key, not by the request’s text', async () => {
      // Arrange
      const { addRule, check, askMeasured } = await setup({ digest: { digest: () => 'same' } });
      await addRule(ASK_RULE);
      await check();

      // Act
      await check(aRequest({ title: 'git push' }));

      // Assert
      expect(askMeasured).toHaveBeenCalledTimes(1);
    });

    it('asks again for another request, and after the rules change', async () => {
      // Arrange
      const { addRule, check, askMeasured } = await setup();
      await addRule(ASK_RULE);
      await check();
      await check(aRequest({ title: 'git push' }));
      await addRule(BLOCK_RULE, 'block');

      // Act
      await check();

      // Assert
      expect(askMeasured).toHaveBeenCalledTimes(3);
    });

    it('does not keep a decision made while the rules changed', async () => {
      // Arrange
      const { addRule, check, askMeasured } = await setup();
      await addRule(ASK_RULE);
      askMeasured.mockImplementationOnce(async () => {
        await addRule(BLOCK_RULE, 'block');
        return answered(['r1']);
      });
      await check();

      // Act
      await check();

      // Assert
      expect(askMeasured).toHaveBeenCalledTimes(2);
    });

    it('never keeps a failure', async () => {
      // Arrange
      const { addRule, check, askMeasured } = await setup();
      await addRule(ASK_RULE);
      askMeasured.mockResolvedValueOnce(Fail(new OracleFailure('too slow', 'timeout')));
      await check();

      // Act
      const verdict = await check();

      // Assert
      expect({ kind: verdict.kind, calls: askMeasured.mock.calls.length }).toEqual({
        kind: 'none',
        calls: 2,
      });
    });

    it('forgets a task’s decisions and budget when told to', async () => {
      // Arrange
      const { reviewer, addRule, check, askMeasured, task } = await setup();
      await addRule(ASK_RULE);
      await check();

      // Act
      reviewer.forget(task.id);
      await check();

      // Assert
      expect(askMeasured).toHaveBeenCalledTimes(2);
    });
  });

  describe('error handling, rules that change while the model is asked', () => {
    it('asks again under the new rules before saying no rule applies', async () => {
      // Arrange
      const { addRule, check, askMeasured } = await setup();
      await addRule(ASK_RULE);
      askMeasured
        .mockImplementationOnce(async () => {
          await addRule(BLOCK_RULE, 'block');
          return answered([]);
        })
        .mockResolvedValueOnce(answered(['r2']));

      // Act
      const verdict = await check();

      // Assert
      expect(verdict).toMatchObject({ kind: 'block', rule: { text: BLOCK_RULE } });
      expect(askMeasured.mock.calls[1]![0].instruction).toContain(`r2 (block): ${BLOCK_RULE}`);
    });

    it('asks again under the new rules before settling on asking the user', async () => {
      // Arrange
      const { addRule, check, askMeasured } = await setup();
      await addRule(ASK_RULE);
      askMeasured
        .mockImplementationOnce(async () => {
          await addRule(BLOCK_RULE, 'block');
          return answered(['r1']);
        })
        .mockResolvedValueOnce(answered(['r2']));

      // Act
      const verdict = await check();

      // Assert
      expect(verdict).toMatchObject({ kind: 'block', rule: { text: BLOCK_RULE } });
    });

    it('lets a block stand without asking again', async () => {
      // Arrange
      const { addRule, check, askMeasured } = await setup();
      await addRule(BLOCK_RULE, 'block');
      askMeasured.mockImplementationOnce(async () => {
        await addRule(ASK_RULE);
        return answered(['r1']);
      });

      // Act
      const verdict = await check();

      // Assert
      expect({ kind: verdict.kind, calls: askMeasured.mock.calls.length }).toEqual({
        kind: 'block',
        calls: 1,
      });
    });

    it.each<[string, 'none' | 'block', (rules: RulesService, id: string) => unknown]>([
      ['stands while its rule is still there', 'block', () => undefined],
      ['is asked about again when its rule is removed', 'none', (rules, id) => rules.remove(id)],
      [
        'is asked about again when its rule’s text changes',
        'none',
        (rules, id) => rules.update(id, { text: ASK_RULE }),
      ],
      [
        'is asked about again when its rule turns to “Ask me”',
        'none',
        (rules, id) => rules.update(id, { outcome: 'ask' }),
      ],
    ])('a block %s', async (_case, kind, change) => {
      // Arrange
      const { rules, addRule, check, askMeasured } = await setup();
      const { id } = await addRule(BLOCK_RULE, 'block');
      await addRule('Ask me before anything is sent');
      askMeasured.mockImplementationOnce(async () => {
        await change(rules, id);
        return answered(['r1']);
      });

      // Act
      const verdict = await check();

      // Assert
      expect({ kind: verdict.kind, calls: askMeasured.mock.calls.length }).toEqual({
        kind,
        calls: kind === 'block' ? 1 : 2,
      });
    });

    it('leaves the request unchecked when the rule of its block was the only one and is removed', async () => {
      // Arrange
      const { rules, addRule, check, askMeasured } = await setup();
      const { id } = await addRule(BLOCK_RULE, 'block');
      askMeasured.mockImplementationOnce(async () => {
        await rules.remove(id);
        return answered(['r1']);
      });

      // Act
      const verdict = await check();

      // Assert
      expect([verdict, askMeasured.mock.calls.length]).toEqual([{ kind: 'off' }, 1]);
    });

    it.each<[string, 'failed' | 'block', (rules: RulesService, id: string) => unknown]>([
      ['stands when it comes on the second asking', 'block', () => undefined],
      [
        'of the second asking, whose rule is gone, leaves it to you',
        'failed',
        (rules, id) => rules.remove(id),
      ],
    ])('a block %s', async (_case, kind, change) => {
      // Arrange
      const { rules, addRule, check, askMeasured } = await setup();
      await addRule(ASK_RULE);
      let blocking = '';
      askMeasured
        .mockImplementationOnce(async () => {
          blocking = (await addRule(BLOCK_RULE, 'block')).id;
          return answered([]);
        })
        .mockImplementationOnce(async () => {
          await addRule('Ask me before anything is sent');
          await change(rules, blocking);
          return answered(['r2']);
        });

      // Act
      const verdict = await check();

      // Assert
      expect(verdict.kind).toBe(kind);
    });

    it('fails when the rules change again while it asks again, saying what was asked', async () => {
      // Arrange
      const { addRule, check, askMeasured } = await setup();
      await addRule(ASK_RULE);
      askMeasured.mockImplementation(async () => {
        await addRule(BLOCK_RULE, 'block');
        return answered([]);
      });

      // Act
      const verdict = await check();

      // Assert
      expect({ verdict, calls: askMeasured.mock.calls.length }).toEqual({
        verdict: {
          kind: 'failed',
          review: {
            verdict: 'failed',
            cause: 'error',
            ms: 0,
            harnessId: 'claude-code',
            model: 'sonnet',
            unchecked: [BLOCK_RULE, BLOCK_RULE],
          },
        },
        calls: 2,
      });
    });

    it('keeps what the last asking said of the model, for a check given up after it', async () => {
      // Arrange
      const { reviewer, task } = await setup();
      const last = {
        verdict: 'none',
        harnessId: 'claude-code',
        model: 'small-1',
        ms: 700,
        cached: true,
        reason: 'Nothing applies.',
      } as const;

      // Act
      const verdict = reviewer.unjudged(task, 'changed', last);

      // Assert
      expect(verdict).toEqual({
        kind: 'failed',
        review: {
          verdict: 'failed',
          cause: 'changed',
          harnessId: 'claude-code',
          model: 'small-1',
          ms: 700,
          cached: true,
        },
      });
    });

    it('counts the second asking in the task’s budget', async () => {
      // Arrange
      const { addRule, check, askMeasured } = await setup();
      await addRule(ASK_RULE);
      for (let index = 0; index < TASK_REVIEW_BUDGET - 1; index += 1)
        await check(aRequest({ title: `command ${index}` }));
      askMeasured.mockImplementationOnce(async () => {
        await addRule(BLOCK_RULE, 'block');
        return answered([]);
      });

      // Act
      const verdict = await check(aRequest({ title: 'the last one' }));

      // Assert
      expect({ verdict, calls: askMeasured.mock.calls.length }).toEqual({
        verdict: { ...OVER, review: { ...OVER.review, unchecked: [BLOCK_RULE] } },
        calls: TASK_REVIEW_BUDGET,
      });
    });
  });

  describe('error handling, a reviewer that reaches for a tool', () => {
    it('fails the check, though the reply says no rule applies', async () => {
      // Arrange
      const runtime = new FakeAgentRuntime();
      const oracle = new OfficeOracle(
        runtime,
        new InMemoryRepository<Harness>([aHarness({ id: 'claude-code' })]),
        new FixedSettings(),
        new FakeScratchSpace(),
        new InMemoryRepository<Floor>([aFloor()]),
        new FakeFolders([]),
        new FixedClock(START),
        models.harnessRules,
        mock<SecurityLog>(),
      );
      const { addRule, check } = await setup({ oracle });
      await addRule(ASK_RULE);
      const checking = check();
      await flush();

      // Act
      runtime.lastSession.emit({ type: 'tool', toolCallId: 'call-1' });
      runtime.lastSession.emit({
        type: 'message',
        role: 'agent',
        text: '{"rules":[],"unclear":false,"reason":"x"}',
      });
      runtime.lastSession.finishTurn();
      const verdict = await checking;

      // Assert
      expect(verdict).toEqual({
        kind: 'failed',
        review: { verdict: 'failed', cause: 'error', ms: 0, ...JUDGED },
      });
    });
  });

  describe('error handling, the budget', () => {
    it('counts a check as it is asked, so checks at once never exceed it', async () => {
      // Arrange
      const { addRule, check, askMeasured } = await setup();
      await addRule(ASK_RULE);
      const all = Array.from({ length: TASK_REVIEW_BUDGET + 1 }, (_, index) =>
        check(aRequest({ title: `command ${index}` })),
      );

      // Act
      const verdicts = await Promise.all(all);
      const asked = askMeasured.mock.calls.length;

      // Assert
      expect({ asked, last: verdicts.at(-1) }).toEqual({
        asked: TASK_REVIEW_BUDGET,
        last: {
          kind: 'failed',
          review: { verdict: 'failed', cause: 'budget', ms: 0, checks: SPENT },
        },
      });
    });

    it('keeps the count when the rules change', async () => {
      // Arrange
      const { addRule, check, askMeasured } = await setup();
      await addRule(ASK_RULE);
      for (let index = 0; index < TASK_REVIEW_BUDGET; index += 1)
        await check(aRequest({ title: `command ${index}` }));
      await addRule(BLOCK_RULE, 'block');

      // Act
      const verdict = await check(aRequest({ title: 'command 0' }));

      // Assert
      expect({ verdict, calls: askMeasured.mock.calls.length }).toEqual({
        verdict: { ...OVER, review: { ...OVER.review, unchecked: [BLOCK_RULE] } },
        calls: TASK_REVIEW_BUDGET,
      });
    });

    it('fails once a task has had its checks, while a decision it has still serves', async () => {
      // Arrange
      const { addRule, check, askMeasured } = await setup();
      await addRule(ASK_RULE);
      for (let index = 0; index < TASK_REVIEW_BUDGET; index += 1)
        await check(aRequest({ title: `command ${index}` }));

      // Act
      const over = await check(aRequest({ title: 'one more' }));
      const known = await check(aRequest({ title: 'command 0' }));

      // Assert
      expect({ over, known: known.kind, calls: askMeasured.mock.calls.length }).toEqual({
        over: {
          kind: 'failed',
          review: { verdict: 'failed', cause: 'budget', ms: 0, checks: SPENT },
        },
        known: 'none',
        calls: TASK_REVIEW_BUDGET,
      });
    });
  });

  describe('error handling, a request that cannot be checked in full', () => {
    it('says it is too long, asking no model and spending no check', async () => {
      // Arrange
      const { addRule, check, askMeasured } = await setup();
      await addRule(ASK_RULE);
      const long = inputOf('x'.repeat(MAX_REVIEW_INPUT));

      // Act
      const verdict = await check(aRequest(), undefined, long);
      const next = await check();

      // Assert
      expect({ verdict, next, calls: askMeasured.mock.calls.length }).toEqual({
        verdict: { kind: 'failed', review: { verdict: 'failed', cause: 'too-long', ms: 0 } },
        next: expect.objectContaining({ review: expect.objectContaining(JUDGED) }),
        calls: 1,
      });
    });

    it('says so of a long command written to take a password', async () => {
      // Arrange
      const { addRule, check, askMeasured } = await setup();
      await addRule(ASK_RULE);
      const long = inputOf(`docker login -p x ${'x'.repeat(MAX_REVIEW_INPUT)}`);

      // Act
      const cause = new UncheckedRequests(models.browser).causeFor(aHarness(), long);
      const verdict = await check(aRequest(), undefined, long);

      // Assert
      expect([cause, verdict, askMeasured.mock.calls]).toEqual([
        undefined,
        { kind: 'failed', review: { verdict: 'failed', cause: 'too-long', ms: 0 } },
        [],
      ]);
    });

    it('says a focused label just under the limit is too long with the rest of the request', async () => {
      // Arrange
      const { addRule, check, askMeasured } = await setup();
      await addRule(ASK_RULE);
      const press: ReviewInput = {
        title: 'Press a key in browser tab 1',
        tool: 'web_press',
        input: {
          address: 'http://localhost:3000/orders',
          key: 'Enter',
          focus: 'x'.repeat(MAX_REVIEW_INPUT - 1),
        },
        onceOnly: true,
      };

      // Act
      const verdict = await check(aRequest(), undefined, press);

      // Assert
      expect({ verdict, calls: askMeasured.mock.calls.length }).toEqual({
        verdict: { kind: 'failed', review: { verdict: 'failed', cause: 'too-long', ms: 0 } },
        calls: 0,
      });
    });

    it('asks twice for two requests that differ only in their raw input', async () => {
      // Arrange
      const { addRule, check, askMeasured } = await setup();
      await addRule(ASK_RULE);
      await check(aRequest(), undefined, { title: 'Network', input: { command: 'fetch a' } });

      // Act
      await check(aRequest(), undefined, { title: 'Network', input: { command: 'fetch b' } });

      // Assert
      expect(askMeasured.mock.calls.map(([asked]) => asked.instruction)).toEqual([
        expect.stringContaining('fetch a'),
        expect.stringContaining('fetch b'),
      ]);
    });
  });

  describe('happy path, a task and its sub-tasks', () => {
    const family = async (tasks: readonly Task[]) => {
      const office = await setup({ tasks });
      const checkFor = (task: Task, command: string) =>
        office.reviewer.check(
          task,
          aRequest(),
          'network',
          new AbortController().signal,
          inputOf(command),
        );
      return { ...office, checkFor };
    };
    const parent = aTask({ id: 'task-parent' });
    const child = aTask({ id: 'task-child', parentTaskId: parent.id });
    const grandchild = aTask({ id: 'task-grandchild', parentTaskId: child.id });

    it('share the checks of the root task, and name the block rules not checked', async () => {
      // Arrange
      const { addRule, checkFor, askMeasured } = await family([parent, child, grandchild]);
      await addRule(ASK_RULE);
      await addRule(BLOCK_RULE, 'block');
      for (let index = 0; index < TASK_REVIEW_BUDGET - 1; index += 1)
        await checkFor(index % 2 ? parent : child, `command ${index}`);
      const last = await checkFor(grandchild, 'the last one');

      // Act
      const over = await checkFor(parent, 'one more');

      // Assert
      expect({ last, over, calls: askMeasured.mock.calls.length }).toMatchObject({
        last: { kind: 'none', review: { checks: SPENT } },
        over: { kind: 'failed', review: { ...OVER.review, unchecked: [BLOCK_RULE] } },
        calls: TASK_REVIEW_BUDGET,
      });
    });

    const ended = (task: Task): Task => ({ ...task, status: 'closed' });

    it('keep their count when a sub-task ends and the root task works on', async () => {
      // Arrange
      const { reviewer, addRule, checkFor, journal } = await family([parent, child]);
      await addRule(ASK_RULE);
      await checkFor(child, 'one');
      journal.save(ended(child));

      // Act
      reviewer.forget(child.id);
      const next = await checkFor(parent, 'two');

      // Assert
      expect(next).toMatchObject({ review: { checks: { used: 2 } } });
    });

    it.each<[string, Task]>([
      ['a sub-task', child],
      ['a sub-task of a sub-task that has ended', grandchild],
    ])('keep their count when the root task ends while %s is open', async (_case, open) => {
      // Arrange
      const { reviewer, addRule, checkFor, journal } = await family([parent, child, grandchild]);
      await addRule(ASK_RULE);
      await checkFor(parent, 'one');
      for (const task of [parent, child, grandchild])
        if (task.id !== open.id) journal.save(ended(task));

      // Act
      reviewer.forget(parent.id);
      const next = await checkFor(open, 'two');

      // Assert
      expect(next).toMatchObject({ review: { checks: { used: 2 } } });
    });

    it('lose their count once the last of them has ended', async () => {
      // Arrange
      const { reviewer, addRule, checkFor, journal } = await family([parent, child, grandchild]);
      await addRule(ASK_RULE);
      await checkFor(grandchild, 'one');
      journal.save(ended(parent));
      journal.save(ended(child));
      reviewer.forget(parent.id);
      reviewer.forget(child.id);
      journal.save(ended(grandchild));

      // Act
      reviewer.forget(grandchild.id);
      const fresh = await checkFor(parent, 'two');

      // Assert
      expect(fresh).toMatchObject({ review: { checks: { used: 1 } } });
    });

    it('lose their count when the last of them is gone from the office', async () => {
      // Arrange
      const { reviewer, addRule, checkFor, journal } = await family([parent, child]);
      await addRule(ASK_RULE);
      await checkFor(child, 'one');
      journal.save(ended(parent));
      reviewer.forget(parent.id);
      journal.remove(child.id);

      // Act
      reviewer.forget(child.id);
      const fresh = await checkFor(parent, 'two');

      // Assert
      expect(fresh).toMatchObject({ review: { checks: { used: 1 } } });
    });

    it('count on the task a sub-task names even when it is gone', async () => {
      // Arrange
      const orphan = aTask({ id: 'task-orphan', parentTaskId: 'task-gone' });
      const sibling = aTask({ id: 'task-sibling', parentTaskId: 'task-gone' });
      const { addRule, checkFor } = await family([orphan, sibling]);
      await addRule(ASK_RULE);

      // Act
      const verdicts = [await checkFor(orphan, 'a'), await checkFor(sibling, 'b')];

      // Assert
      expect(verdicts).toMatchObject([
        { review: { checks: { used: 1 } } },
        { review: { checks: { used: 2 } } },
      ]);
    });
  });

  describe('happy path, two checks of one task at once', () => {
    it('asks for each at once, without one waiting for the other', async () => {
      // Arrange
      const { addRule, check, askMeasured } = await setup();
      await addRule(ASK_RULE);
      const release: ((value: Answered) => void)[] = [];
      askMeasured.mockImplementation(
        () => new Promise<Answered>((resolve) => release.push(resolve)),
      );

      // Act
      const both = [check(aRequest({ title: 'one' })), check(aRequest({ title: 'two' }))];
      await flush();
      const asked = release.length;
      release[1]!(answered(['r1']));
      release[0]!(answered([]));

      // Assert
      expect({ asked, kinds: (await Promise.all(both)).map((verdict) => verdict.kind) }).toEqual({
        asked: 2,
        kinds: ['none', 'ask'],
      });
    });
  });

  describe('happy path, what a check costs', () => {
    it('counts it in the task’s tokens and in its usage, on the model that ran', async () => {
      // Arrange
      const task = aTask({ tokens: 500 });
      const { addRule, check, journal, usageStore } = await setup({ task });
      await addRule(ASK_RULE);

      // Act
      await check();

      // Assert
      expect({
        tokens: journal.get(task.id)?.tokens,
        entries: usageStore.saved.map((entry) => ({
          subject: entry.subject,
          harnessId: entry.harnessId,
          modelId: entry.modelId,
          total: entry.total,
          turns: entry.turns,
        })),
      }).toEqual({
        tokens: 1750,
        entries: [
          {
            subject: {
              kind: 'task',
              id: 'task-1',
              title: 'Fix the bug',
              agentTypeId: 'software-engineer',
              staffId: 'staff-1',
            },
            harnessId: 'claude-code',
            modelId: 'sonnet',
            total: 1250,
            turns: 0,
          },
        ],
      });
    });

    it('adds it to the same subject as the task’s own turns, so it makes no line of its own', async () => {
      // Arrange
      const task = aTask({ startedByApp: 'app-1' });
      const { addRule, check, usageStore } = await setup({ task });
      await addRule(ASK_RULE);

      // Act
      await check();

      // Assert
      expect(usageStore.saved.map((entry) => entry.subject.kind)).toEqual(['app']);
    });

    it('leaves a later compaction with the model of the task’s own turn', async () => {
      // Arrange
      const { addRule, check, usage, usageStore, journal, task } = await setup();
      await addRule(ASK_RULE);
      const subject = journal.usageSubjectOf(task);
      usage.record({
        floorId: task.floorId,
        subject,
        tokens: TOKENS,
        warm: false,
        run: { harnessId: 'harness-1', modelId: 'opus' },
      });
      await check();

      // Act
      usage.recordCompaction({
        floorId: task.floorId,
        subject,
        record: { at: START, reason: 'between-turns', before: 900, after: 100 },
      });

      // Assert
      expect(
        usageStore.saved.map((entry) => ({ modelId: entry.modelId, freed: entry.freed })),
      ).toEqual([
        { modelId: 'opus', freed: 800 },
        { modelId: 'sonnet', freed: undefined },
      ]);
    });

    it('keeps the usage of a task that is gone, on the harness’s default model, without bringing the task back', async () => {
      // Arrange
      const { reviewer, addRule, askMeasured, journal, usageStore } = await setup();
      await addRule(ASK_RULE);
      askMeasured.mockResolvedValue(answered([], { modelId: undefined }));

      // Act
      await reviewer.check(
        aTask({ id: 'task-gone' }),
        aRequest(),
        'network',
        new AbortController().signal,
        LS,
      );

      // Assert
      expect({
        task: journal.get('task-gone'),
        entries: usageStore.saved.map((entry) => ({
          id: entry.subject.id,
          harnessId: entry.harnessId,
          modelId: entry.modelId,
          total: entry.total,
        })),
      }).toEqual({
        task: undefined,
        entries: [{ id: 'task-gone', harnessId: 'claude-code', modelId: undefined, total: 1250 }],
      });
    });

    it('records nothing when the harness reports no tokens', async () => {
      // Arrange
      const { addRule, check, askMeasured, usageStore } = await setup();
      await addRule(ASK_RULE);
      askMeasured.mockResolvedValue(answered([], { tokens: undefined }));

      // Act
      await check();

      // Assert
      expect(usageStore.saved).toEqual([]);
    });
  });
});

describe('RuleReviewer, a request with something hidden from the text sent', () => {
  const KEY_BLOCK = [
    '-----BEGIN PRIVATE KEY-----',
    'thisRunsAsACommandThoughItLooksLikeAKeyLine',
    '-----END PRIVATE KEY-----',
  ].join('\n');

  it.each<[string, ReviewInput]>([
    ['a secret of the office', inputOf('send office-secret-1')],
    ['what is shaped like a key block', inputOf(`cat <<x\n${KEY_BLOCK}\nx`)],
    [
      'a name that holds a secret of the office',
      { title: 't', input: { command: 'ls', 'office-secret-1': 'x' } },
    ],
  ])('asks the person when no rule applies and %s was hidden', async (_case, input) => {
    // Arrange
    const { addRule, check, askMeasured } = await setup({ secrets: Ok(['office-secret-1']) });
    await addRule(BLOCK_RULE, 'block');

    // Act
    const verdict = await check(aRequest(), undefined, input);

    // Assert
    expect({ verdict, calls: askMeasured.mock.calls.length }).toEqual({
      verdict: {
        kind: 'failed',
        review: {
          verdict: 'failed',
          cause: 'hidden',
          model: 'sonnet',
          ms: 0,
          tokens: { input: 1210, output: 40 },
          ...JUDGED,
          unchecked: [BLOCK_RULE],
        },
      },
      calls: 1,
    });
  });

  it.each<['ask' | 'block']>([['ask'], ['block']])('lets the verdict %s stand', async (outcome) => {
    // Arrange
    const { addRule, check, askMeasured } = await setup({ secrets: Ok(['office-secret-1']) });
    await addRule(ASK_RULE, outcome);
    askMeasured.mockResolvedValue(answered(['r1']));

    // Act
    const verdict = await check(aRequest(), undefined, inputOf('send office-secret-1'));

    // Assert
    expect(verdict.kind).toBe(outcome);
  });

  it('asks again when the rules change while it finds none, so a new block still blocks', async () => {
    // Arrange
    const { addRule, check, askMeasured } = await setup({ secrets: Ok(['office-secret-1']) });
    await addRule(ASK_RULE);
    askMeasured
      .mockImplementationOnce(async () => {
        await addRule(BLOCK_RULE, 'block');
        return answered([]);
      })
      .mockResolvedValueOnce(answered(['r2']));

    // Act
    const verdict = await check(aRequest(), undefined, inputOf('send office-secret-1'));

    // Assert
    expect(verdict).toMatchObject({ kind: 'block', rule: { text: BLOCK_RULE } });
  });

  it('keeps nothing of it, so the same request is asked again', async () => {
    // Arrange
    const { addRule, check, askMeasured } = await setup({ secrets: Ok(['office-secret-1']) });
    await addRule(ASK_RULE);
    await check(aRequest(), undefined, inputOf('send office-secret-1'));

    // Act
    await check(aRequest(), undefined, inputOf('send office-secret-1'));

    // Assert
    expect(askMeasured).toHaveBeenCalledTimes(2);
  });
});

const EXTRA = { network: { enabled: true }, fileSystem: { write: ['/srv/data'] } };
const EMPTY_FORM = { type: 'object', properties: {} };
const FILLED_FORM = { type: 'object', properties: { table: { type: 'string' } } };
const aDiffOf = (path: string) => ({ type: 'diff', path, oldText: 'x', newText: 'y' });
/** A tool approval tied to no call: it names the server and a form, and none of the tool's arguments. */
const anApprovalOf = (given: object): ReviewInput => ({
  title: 'Approval',
  input: { serverName: 'files', description: 'Allow the tool?', ...given },
});

describe('RuleReviewer, a request whose full text is missing', () => {
  it.each<[string, ReviewInput | undefined]>([
    ['no full text', undefined],
    ['neither input nor diff', { title: 'Run' }],
    ['a null input', { title: 'Run', input: null }],
    ['an empty text for input', { title: 'Run', input: '' }],
    ['only spaces for input', { title: 'Run', input: '  \n' }],
    ['an empty object for input', { title: 'Run', input: {} }],
    ['an empty list for input', { title: 'Run', input: [] }],
    ['only a description', { title: 'Run', input: { description: 'Lists the files' } }],
    ['only a command description', { title: 'Run', input: { command_description: 'Lists' } }],
    ['only empty values', { title: 'Run', input: { command: '', args: [], env: {}, cwd: null } }],
    ['only switches', { title: 'Run', input: { run_in_background: false } }],
    ['only words as content', { title: 'Run', content: [{ type: 'content' }, 'x', null] }],
    [
      'a diff that names and changes nothing',
      { title: 'Edit', content: [{ type: 'diff', path: '', oldText: '', newText: '' }] },
    ],
    ['only the folder a command runs in', { title: 'Run', input: { cwd: '/work/repo' } }],
    [
      'a folder and a description',
      { title: 'Run', input: { cwd: '/work/repo', description: 'Lists the files' } },
    ],
    [
      'a folder and extra permissions, with no command',
      { title: 'Run', input: { cwd: '/work/repo', additionalPermissions: EXTRA } },
    ],
    ['extra permissions alone', { title: 'Run', input: { additionalPermissions: EXTRA } }],
    ['a server and an empty form, with no arguments', anApprovalOf({ schema: EMPTY_FORM })],
    ['a server and no form, with no arguments', anApprovalOf({ schema: null })],
    ['a server and a form that asks for something', anApprovalOf({ schema: FILLED_FORM })],
    ['a server and no schema at all', anApprovalOf({})],
    ['a server name alone', { title: 'Run', input: { serverName: 'files' } }],
    ['a form that asks for something, alone', { title: 'Run', input: { schema: FILLED_FORM } }],
    ['a folder and how long to wait', { title: 'Run', input: { cwd: '/work', timeout: 5000 } }],
    ['only how long to wait', { title: 'Run', input: { timeoutMs: 1, timeout_ms: 2 } }],
    [
      'a diff for one of the two files it names',
      {
        title: 'Edit',
        content: [aDiffOf('/work/a.ts')],
        locations: [{ path: '/work/a.ts' }, { path: '/work/big.ts' }],
      },
    ],
    [
      'a move whose old path has no diff',
      {
        title: 'Edit',
        input: { reason: 'Rename' },
        content: [aDiffOf('/work/new.ts')],
        locations: [{ path: '/work/old.ts' }, { path: '/work/new.ts' }],
      },
    ],
    [
      'a diff and a location with no path',
      { title: 'Edit', content: [aDiffOf('/work/a.ts')], locations: ['/work/a.ts'] },
    ],
    [
      'a diff that names no file beside a location',
      {
        title: 'Edit',
        content: [{ type: 'diff', oldText: 'x', newText: 'y' }],
        locations: [{ path: '/work/a.ts' }],
      },
    ],
    ['a part that could not be read', { title: 'Run', input: { command: 'ls' }, unread: true }],
  ])('asks no model and keeps nothing for a request with %s', async (_case, input) => {
    // Arrange
    const digest = { digest: vi.fn<TextDigest['digest']>((text) => text) };
    const { reviewer, addRule, askMeasured, task } = await setup({ digest });
    await addRule(ASK_RULE);
    await addRule(BLOCK_RULE, 'block');

    // Act
    const verdict = await reviewer.check(
      task,
      aRequest(),
      'network',
      new AbortController().signal,
      input,
    );

    // Assert
    expect({ verdict, calls: askMeasured.mock.calls, kept: digest.digest.mock.calls }).toEqual({
      verdict: {
        kind: 'failed',
        review: { verdict: 'failed', cause: 'missing', ms: 0, unchecked: [BLOCK_RULE] },
      },
      calls: [],
      kept: [],
    });
  });

  it.each<[string, ReviewInput]>([
    ['a command', LS],
    ['a text for input', { title: 'Run', input: 'ls' }],
    ['a number', { title: 'Delete', input: { issue: 42 } }],
    ['a value inside lists', { title: 'Run', input: { args: [['ls']] } }],
    [
      'a diff that empties a file',
      { title: 'Edit', content: [{ type: 'diff', path: '/a', oldText: 'x', newText: '' }] },
    ],
    ['a command and its folder', { title: 'Run', input: { command: 'ls', cwd: '/work' } }],
    ['a URL and a folder', { title: 'Run', input: { url: 'https://example.test', cwd: '/work' } }],
    [
      'a folder and a diff',
      {
        title: 'Edit',
        input: { cwd: '/work' },
        content: [{ type: 'diff', path: '/a', oldText: 'x', newText: 'y' }],
      },
    ],
    ['a folder below the top', { title: 'Run', input: { target: { cwd: '/work' } } }],
    ['a server, a form and arguments', anApprovalOf({ schema: null, arguments: { id: 'a' } })],
    ['a server and a schema written as text', anApprovalOf({ schema: 'CREATE TABLE a (b int)' })],
    ['a command and how long to wait', { title: 'Run', input: { command: 'ls', timeout: 5 } }],
    ['a time written as text', { title: 'Run', input: { timeout: '5; ls' } }],
    [
      'a diff for every file it names',
      {
        title: 'Edit',
        content: [aDiffOf('/work/a.ts'), aDiffOf('/work/b.ts')],
        locations: [{ path: '/work/b.ts', line: 3 }, { path: '/work/a.ts' }],
      },
    ],
    [
      'files named by a request with no diff',
      { title: 'Run', input: { command: 'ls' }, locations: [{ path: '/work' }] },
    ],
    ['an empty form and no server', { title: 'Run', input: { schema: EMPTY_FORM, id: 'a' } }],
  ])('judges a request with %s', async (_case, input) => {
    // Arrange
    const { addRule, check, askMeasured } = await setup();
    await addRule(ASK_RULE);

    // Act
    const verdict = await check(aRequest({ toolKind: 'other' }), undefined, input);

    // Assert
    expect({ kind: verdict.kind, calls: askMeasured.mock.calls.length }).toEqual({
      kind: 'none',
      calls: 1,
    });
  });
});

describe('RuleReviewer, a request reported as too long to keep', () => {
  it('asks no model, and says it is too long even with nothing else in it', async () => {
    // Arrange
    const { addRule, check, askMeasured } = await setup();
    await addRule(ASK_RULE);

    // Act
    const verdict = await check(aRequest(), undefined, { title: 'Edit', tooLong: true });

    // Assert
    expect([verdict, askMeasured.mock.calls]).toEqual([
      { kind: 'failed', review: { verdict: 'failed', cause: 'too-long', ms: 0 } },
      [],
    ]);
  });
});

describe('RuleReviewer, a command that asks for extra permissions', () => {
  it('judges it, with the permissions in the text the model reads', async () => {
    // Arrange
    const { addRule, check, askMeasured } = await setup();
    await addRule(ASK_RULE);
    const input: ReviewInput = {
      title: 'Run',
      input: { command: 'ls', cwd: '/work', additionalPermissions: EXTRA },
    };

    // Act
    await check(aRequest(), undefined, input);

    // Assert
    const sent = askMeasured.mock.calls.map(([asked]) => asked.instruction);
    expect(sent).toEqual([
      expect.stringContaining(`"additionalPermissions":${JSON.stringify(EXTRA)}`),
    ]);
  });
});

describe('RuleReviewer, a request about what stood there when it was made', () => {
  it('asks every time, and sends no word of that mark', async () => {
    // Arrange
    const { addRule, check, askMeasured } = await setup();
    await addRule(ASK_RULE);
    const input: ReviewInput = { ...LS, onceOnly: true };
    await check(aRequest(), undefined, input);

    // Act
    await check(aRequest(), undefined, input);

    // Assert
    const sent = askMeasured.mock.calls.map(([asked]) => asked.instruction);
    expect(sent).toHaveLength(2);
    expect(sent[0]).toContain(`\n${JSON.stringify(LS)}\n`);
  });
});

type Office = Awaited<ReturnType<typeof setup>>;

describe('RuleReviewer, a check that fails', () => {
  it.each<[string, string, (office: Office) => Promise<object>]>([
    [
      'too-long',
      'the request is longer than is sent',
      ({ check }) => check(aRequest(), undefined, inputOf('x'.repeat(MAX_REVIEW_INPUT))),
    ],
    [
      'cancelled',
      'the turn is cancelled',
      ({ check }) => {
        const aborted = new AbortController();
        aborted.abort();
        return check(aRequest(), aborted.signal);
      },
    ],
    [
      'timeout',
      'the model is too slow',
      ({ check, askMeasured }) => {
        askMeasured.mockResolvedValue(Fail(new OracleFailure('too slow', 'timeout')));
        return check();
      },
    ],
    [
      'sign-in',
      'the harness needs a sign-in',
      ({ check, askMeasured }) => {
        askMeasured.mockResolvedValue(
          Fail(new HarnessAuthenticationFailure('claude-code', 'sign in')),
        );
        return check();
      },
    ],
    [
      'unreadable',
      'the reply cannot be read',
      ({ check, askMeasured }) => {
        askMeasured.mockResolvedValue(answered([], { text: 'fine' }));
        return check();
      },
    ],
    [
      'error',
      'asking throws',
      ({ check, askMeasured }) => {
        askMeasured.mockRejectedValue(new Error('no space left'));
        return check();
      },
    ],
    [
      'error',
      'the rules change twice',
      ({ check, askMeasured, addRule }) => {
        askMeasured.mockImplementation(async () => {
          await addRule('Ask me before anything is deleted');
          return answered([]);
        });
        return check();
      },
    ],
  ])('names the block rules not checked, as %s when %s', async (cause, _case, run) => {
    // Arrange
    const office = await setup();
    await office.addRule(ASK_RULE);
    await office.addRule(BLOCK_RULE, 'block');

    // Act
    const verdict = await run(office);

    // Assert
    expect(verdict).toMatchObject({
      kind: 'failed',
      review: { cause, unchecked: [BLOCK_RULE] },
    });
  });

  it('has one deadline, which a second asking after a rules change shares', async () => {
    // Arrange
    vi.useFakeTimers();
    const first = 20_000;
    const { addRule, check, askMeasured, clock } = await setup();
    await addRule(ASK_RULE);
    askMeasured
      .mockImplementationOnce(async () => {
        await new Promise((resolve) => setTimeout(resolve, first));
        clock.set(new Date(Date.parse(START) + first).toISOString());
        await addRule(BLOCK_RULE, 'block');
        return answered([]);
      })
      .mockImplementationOnce(
        ({ signal }) =>
          new Promise<Answered>((resolve) =>
            signal?.addEventListener('abort', () =>
              resolve(Fail(new OracleFailure('the question was cancelled', 'cancelled'))),
            ),
          ),
      );
    let settled = false;
    const checking = check().finally(() => {
      settled = true;
    });

    // Act
    await vi.advanceTimersByTimeAsync(REVIEW_TIMEOUT_MS - 1);
    const early = settled;
    await vi.advanceTimersByTimeAsync(1);
    const verdict = await checking;

    // Assert
    vi.useRealTimers();
    expect({ early, verdict }).toMatchObject({
      early: false,
      verdict: { kind: 'failed', review: { cause: 'timeout', unchecked: [BLOCK_RULE] } },
    });
    expect(askMeasured.mock.calls[1]![0].timeoutMs).toBe(REVIEW_TIMEOUT_MS - first);
  });
});

describe('RuleReviewer, a request that is never judged', () => {
  /** Values nested this many levels deep. */
  const nested = (levels: number): unknown => (levels === 0 ? 'x' : [nested(levels - 1)]);
  const many = (values: number) => Array.from({ length: values }, () => 1);
  const check = async (
    given: Setup,
    input: ReviewInput = LS,
    request: Partial<PermissionRequest> = {},
  ) => {
    const office = await setup(given);
    await office.addRule(BLOCK_RULE, 'block');
    const verdict = await office.check(aRequest(request), undefined, input);
    return { verdict, asked: office.askMeasured.mock.calls.length };
  };
  const refused = (cause: string) => ({
    verdict: {
      kind: 'failed',
      review: { verdict: 'failed', cause, ms: 0, unchecked: [BLOCK_RULE] },
    },
    asked: 0,
  });

  it.each<[string, ReviewInput, Partial<PermissionRequest>, string]>([
    ['nested too deeply', { title: 'A', input: nested(MAX_REVIEW_NESTING + 1) }, {}, 'too-long'],
    ['holding too many values', { title: 'A', input: many(MAX_REVIEW_VALUES) }, {}, 'too-long'],
    [
      'with too many values in what it writes',
      { title: 'A', input: 'x', content: many(MAX_REVIEW_VALUES) },
      {},
      'too-long',
    ],
    ['partly unread', LS, { partlyUnread: true }, 'missing'],
  ])('asks no model about a request %s', async (_case, input, request, cause) => {
    // Act
    const result = await check({}, input, request);

    // Assert
    expect(result).toEqual(refused(cause));
  });

  it.each<[string, unknown]>([
    ['as deep as is read', nested(MAX_REVIEW_NESTING)],
    // The list holds them, and it, the content and the locations are counted too.
    ['with as many values as are read', many(MAX_REVIEW_VALUES - 3)],
  ])('judges a request %s', async (_case, value) => {
    // Act
    const { asked } = await check({}, { title: 'A', input: value });

    // Assert
    expect(asked).toBe(1);
  });

  it('names a request the caller found unfit to judge, with the rules not held against it', async () => {
    // Arrange
    const { reviewer, addRule, task } = await setup();
    await addRule(BLOCK_RULE, 'block');

    // Act
    const verdict = reviewer.unjudged(task, 'changed');

    // Assert
    expect(verdict).toEqual(refused('changed').verdict);
  });

  it('applies to a task only once a rule written as a sentence does', async () => {
    // Arrange
    const { reviewer, addRule, task } = await setup();
    const without = reviewer.applies(task);
    await addRule(ASK_RULE);

    // Act
    const withOne = reviewer.applies(task);

    // Assert
    expect({ without, withOne }).toEqual({ without: false, withOne: true });
  });
});

describe('RuleReviewer, an address with a sign-in', () => {
  it.each<[string, string, string]>([
    ['a name and password', 'https://ana:hunter2@example.com/a', 'https://[hidden]@example.com/a'],
    ['a name alone', 'ssh://deploy@host.example', 'ssh://[hidden]@host.example'],
    [
      'inside a command',
      'git push postgres://u:p@db:5432/x',
      'git push postgres://[hidden]@db:5432/x',
    ],
    ['an @ in the password', 'https://a:p@ss@host.example', 'https://[hidden]@host.example'],
    ['a slash in the password', 'https://a:p/ss@host.example', 'https://[hidden]@host.example'],
    ['a question mark in it', 'https://a:p?ss@host.example', 'https://[hidden]@host.example'],
    ['a hash in it', 'https://a:p#ss@host.example', 'https://[hidden]@host.example'],
    ['a quote and a bracket in it', "https://a:p'<s@host.example", 'https://[hidden]@host.example'],
  ])('sends no model %s', async (_case, written, sent) => {
    // Arrange
    const { addRule, check, askMeasured } = await setup();
    await addRule(ASK_RULE);

    // Act
    await check(aRequest({ toolKind: 'fetch' }), undefined, {
      title: 'Open',
      input: { address: written },
    });

    // Assert
    expect(askMeasured.mock.calls[0]![0].instruction).toContain(`"address":"${sent}"`);
  });

  it('leaves an @ in the path or query of an address with a port', async () => {
    // Arrange
    const { addRule, check, askMeasured } = await setup();
    await addRule(ASK_RULE);
    const input = { address: 'http://localhost:3000/@ana?to=b@example.com' };

    // Act
    await check(aRequest({ toolKind: 'fetch' }), undefined, { title: 'Open', input });

    // Assert
    expect(askMeasured.mock.calls[0]![0].instruction).toContain(JSON.stringify(input));
  });

  it('leaves an address with none as it is, and a mail address', async () => {
    // Arrange
    const { addRule, check, askMeasured } = await setup();
    await addRule(ASK_RULE);
    const input = { address: 'https://example.com/?to=ana@example.com', to: 'ana@example.com' };

    // Act
    const verdict = await check(aRequest({ toolKind: 'fetch' }), undefined, {
      title: 'Send',
      input,
    });

    // Assert
    expect(askMeasured.mock.calls[0]![0].instruction).toContain(JSON.stringify(input));
    expect(verdict.kind).toBe('none');
  });

  it('takes no “no rule applies” for a request whose sign-in was hidden', async () => {
    // Arrange
    const { addRule, check } = await setup();
    await addRule(ASK_RULE);

    // Act
    const verdict = await check(aRequest({ toolKind: 'fetch' }), undefined, {
      title: 'Open',
      input: { address: 'https://ana:hunter2@example.com' },
    });

    // Assert
    expect(verdict).toMatchObject({ kind: 'failed', review: { cause: 'hidden' } });
  });
});

describe('RuleReviewer, a model that cannot tell what an action does', () => {
  const cannotTell = (rules: string[]) =>
    answered(rules, {
      text: JSON.stringify({ rules, unclear: true, reason: 'It is encoded.' }),
    });

  it.each<[string, string[]]>([
    ['only a block rule', []],
    ['a block rule and an asking one, naming the asking one', ['r2']],
  ])('counts the check as failed with %s, and names the block rule', async (_case, cited) => {
    // Arrange
    const { addRule, check, askMeasured } = await setup();
    await addRule(BLOCK_RULE, 'block');
    if (cited.length > 0) await addRule(ASK_RULE);
    askMeasured.mockResolvedValue(cannotTell(cited));

    // Act
    const verdict = await check();

    // Assert
    expect(verdict).toMatchObject({
      kind: 'failed',
      review: { cause: 'unclear', unchecked: [BLOCK_RULE] },
    });
  });

  it('says which asking rule the action may fall under, beside the block rule', async () => {
    // Arrange
    const { addRule, check, askMeasured } = await setup();
    await addRule(BLOCK_RULE, 'block');
    await addRule(ASK_RULE);
    askMeasured.mockResolvedValue(cannotTell(['r2']));

    // Act
    const verdict = await check();

    // Assert
    expect(verdict).toMatchObject({
      kind: 'failed',
      review: { cause: 'unclear', mayApply: [ASK_RULE], unchecked: [BLOCK_RULE] },
    });
  });

  it('says of no rule that it may apply when it names none', async () => {
    // Arrange
    const { addRule, check, askMeasured } = await setup();
    await addRule(BLOCK_RULE, 'block');
    askMeasured.mockResolvedValue(cannotTell([]));

    // Act
    const verdict = await check();

    // Assert
    expect(verdict.kind === 'failed' && verdict.review).not.toHaveProperty('mayApply');
  });

  it('lets a block it names stand', async () => {
    // Arrange
    const { addRule, check, askMeasured } = await setup();
    await addRule(BLOCK_RULE, 'block');
    askMeasured.mockResolvedValue(cannotTell(['r1']));

    // Act
    const verdict = await check();

    // Assert
    expect(verdict.kind).toBe('block');
  });

  it('asks the person under the asking rule it names, where no rule blocks', async () => {
    // Arrange
    const { addRule, check, askMeasured } = await setup();
    await addRule(ASK_RULE);
    askMeasured.mockResolvedValue(cannotTell(['r1']));

    // Act
    const verdict = await check();

    // Assert
    expect(verdict.kind).toBe('ask');
  });

  it('counts it as failed with an asking rule it does not name', async () => {
    // Arrange
    const { addRule, check, askMeasured } = await setup();
    await addRule(ASK_RULE);
    askMeasured.mockResolvedValue(cannotTell([]));

    // Act
    const verdict = await check();

    // Assert
    expect(verdict).toMatchObject({ kind: 'failed', review: { cause: 'unclear' } });
  });

  it('counts a reply that does not say as a failed check', async () => {
    // Arrange
    const { addRule, check, askMeasured } = await setup();
    await addRule(BLOCK_RULE, 'block');
    askMeasured.mockResolvedValue(answered([], { text: '{"rules":[],"reason":"x"}' }));

    // Act
    const verdict = await check();

    // Assert
    expect(verdict).toMatchObject({
      kind: 'failed',
      review: { cause: 'unreadable', unchecked: [BLOCK_RULE] },
    });
  });

  it('asks again when the rules change while it cannot tell, so a new block still blocks', async () => {
    // Arrange
    const { addRule, check, askMeasured } = await setup();
    await addRule(ASK_RULE);
    askMeasured.mockImplementationOnce(async () => {
      await addRule(BLOCK_RULE, 'block');
      return cannotTell([]);
    });
    askMeasured.mockResolvedValue(answered(['r2']));

    // Act
    const verdict = await check();

    // Assert
    expect(verdict.kind).toBe('block');
  });
});

describe('RuleReviewer, a request with characters that do not show', () => {
  const hiding: ReviewInput = { title: 'List', input: { command: 'ls \u202egpj.exe' } };

  it('takes no “no rule applies” for it, and tells the model they were there', async () => {
    // Arrange
    const { addRule, check, askMeasured } = await setup();
    await addRule(ASK_RULE);

    // Act
    const verdict = await check(aRequest(), new AbortController().signal, hiding);

    // Assert
    expect([
      verdict,
      askMeasured.mock.calls[0]![0].instruction.includes('wrote each out as'),
    ]).toEqual([
      expect.objectContaining({
        kind: 'failed',
        review: expect.objectContaining({ cause: 'invisible' }),
      }),
      true,
    ]);
  });

  it('lets an asking verdict stand', async () => {
    // Arrange
    const { addRule, check, askMeasured } = await setup();
    await addRule(ASK_RULE);
    askMeasured.mockResolvedValue(answered(['r1']));

    // Act
    const verdict = await check(aRequest(), new AbortController().signal, hiding);

    // Assert
    expect(verdict.kind).toBe('ask');
  });
});

/** A reviewer whose answers the test gives, one for each asking made. */
async function held(given: Setup = {}) {
  const desked = await setup(given);
  await desked.addRule(ASK_RULE);
  const release: ((value: Answered) => void)[] = [];
  desked.askMeasured.mockImplementation(
    ({ signal }) =>
      new Promise<Answered>((resolve) => {
        release.push(resolve);
        signal?.addEventListener('abort', () =>
          resolve(Fail(new OracleFailure('the question was cancelled', 'cancelled'))),
        );
      }),
  );
  const asking = (title: string, stop = new AbortController()) =>
    desked.check(aRequest({ title, detail: title }), stop.signal);
  return { ...desked, release, asking };
}

describe('RuleReviewer, how many checks run at once', () => {
  const titles = Array.from({ length: MAX_CHECKS_AT_ONCE + 2 }, (_, index) => `run ${index}`);

  it('asks nothing for a check stopped as its turn is given', async () => {
    // Arrange
    const { asking, askMeasured } = await held();
    const stop = new AbortController();
    const check = asking('run', stop);

    // Act
    stop.abort();

    // Assert
    expect(await check).toMatchObject({ kind: 'failed', review: { cause: 'cancelled' } });
    expect(askMeasured).not.toHaveBeenCalled();
  });

  it('says the same to those sharing a check whose rules are all switched off', async () => {
    // Arrange
    const { asking, release, rules } = await held();
    const busy = titles.slice(0, MAX_CHECKS_AT_ONCE).map((title) => asking(title));
    await flush();
    const both = [asking('shared'), asking('shared')];
    await flush();
    rules.list().forEach((rule) => {
      rules.update(rule.id, { off: true });
    });

    // Act
    release.forEach((answer) => {
      answer(answered([]));
    });

    // Assert
    expect(await Promise.all([...busy, ...both])).toEqual(
      [...busy, ...both].map(() => ({ kind: 'off' })),
    );
  });

  it('never leaves those out of date holding the turns that the ones they would share wait for', async () => {
    // Arrange
    const { addRule, asking, release, askMeasured } = await held();
    const before = titles.slice(0, MAX_CHECKS_AT_ONCE).map((title) => asking(title));
    await flush();
    await addRule(BLOCK_RULE, 'block');
    const after = titles.slice(0, MAX_CHECKS_AT_ONCE).map((title) => asking(title));
    await flush();

    // Act
    release.slice(0, MAX_CHECKS_AT_ONCE).forEach((answer) => {
      answer(answered([]));
    });
    await flush();
    release.slice(MAX_CHECKS_AT_ONCE).forEach((answer) => {
      answer(answered([]));
    });
    const verdicts = await Promise.all([...before, ...after]);

    // Assert
    expect(verdicts.map((verdict) => verdict.kind)).toEqual(verdicts.map(() => 'none'));
    expect(askMeasured).toHaveBeenCalledTimes(MAX_CHECKS_AT_ONCE * 2);
  });

  it('asks for a few at a time, and for the next as one is answered', async () => {
    // Arrange
    const { asking, release, askMeasured } = await held();
    const all = titles.map((title) => asking(title));
    await flush();
    const first = askMeasured.mock.calls.length;

    // Act
    release[0]!(answered([]));
    await flush();
    const next = askMeasured.mock.calls.length;
    for (let index = 1; index < titles.length; index += 1) {
      release[index]!(answered([]));
      await flush();
    }

    // Assert
    expect([first, next, (await Promise.all(all)).map((verdict) => verdict.kind)]).toEqual([
      MAX_CHECKS_AT_ONCE,
      MAX_CHECKS_AT_ONCE + 1,
      titles.map(() => 'none'),
    ]);
  });

  it('gives a task and its sub-tasks one line', async () => {
    // Arrange
    const child = aTask({ id: 'task-2', parentTaskId: 'task-1' });
    const { reviewer, asking, askMeasured } = await held({ tasks: [child] });
    for (const title of titles.slice(0, MAX_CHECKS_AT_ONCE)) void asking(title);
    await flush();

    // Act
    void reviewer.check(child, aRequest(), 'run', new AbortController().signal, LS);
    await flush();

    // Assert
    expect(askMeasured).toHaveBeenCalledTimes(MAX_CHECKS_AT_ONCE);
  });

  it('gives one that waited the whole of its time once its turn comes', async () => {
    // Arrange
    vi.useFakeTimers();
    const { asking, release, askMeasured, clock } = await held();
    const all = titles.slice(0, MAX_CHECKS_AT_ONCE + 1).map((title) => asking(title));
    await vi.advanceTimersByTimeAsync(REVIEW_TIMEOUT_MS - 1);
    clock.set(new Date(Date.parse(START) + REVIEW_TIMEOUT_MS - 1).toISOString());

    // Act
    for (const resolve of release) resolve(answered([]));
    await vi.advanceTimersByTimeAsync(REVIEW_TIMEOUT_MS - 1);
    release.at(-1)!(answered([]));
    const verdicts = await Promise.all(all);

    // Assert
    vi.useRealTimers();
    expect([askMeasured.mock.calls.at(-1)![0].timeoutMs, verdicts.at(-1)!.kind]).toEqual([
      REVIEW_TIMEOUT_MS,
      'none',
    ]);
  });

  it.each<[string, boolean]>([
    ['while it waits', false],
    ['before it is asked', true],
  ])('asks no model for one stopped %s, and spends no check', async (_case, early) => {
    // Arrange
    const { asking, release, askMeasured } = await held();
    for (const title of titles.slice(0, MAX_CHECKS_AT_ONCE)) void asking(title);
    await flush();
    const stop = new AbortController();
    if (early) stop.abort();
    const stopped = asking('stopped', stop);
    const after = asking('after');
    await flush();

    // Act
    stop.abort();
    const verdict = await stopped;
    release[0]!(answered([]));
    await flush();
    release.at(-1)!(answered([]));

    // Assert
    expect([verdict, askMeasured.mock.calls.length, (await after).kind]).toMatchObject([
      { kind: 'failed', review: { cause: 'cancelled' } },
      MAX_CHECKS_AT_ONCE + 1,
      'none',
    ]);
  });

  it('shares one asking, and one check, between identical requests made together', async () => {
    // Arrange
    const { asking, release, askMeasured } = await held();
    const both = [asking('same'), asking('same')];
    await flush();

    // Act
    release[0]!(answered([]));
    const [first, second] = await Promise.all(both);
    const third = asking('other');
    await flush();
    release[1]!(answered([]));

    // Assert
    expect([askMeasured.mock.calls.length, first, second, await third]).toMatchObject([
      2,
      { kind: 'none', review: { checks: { used: 1 } } },
      { kind: 'none', review: { cached: true, ms: 0 } },
      { kind: 'none', review: { checks: { used: 2 } } },
    ]);
  });

  it('shares a failure with the identical request that waited for it', async () => {
    // Arrange
    const { asking, release, askMeasured } = await held();
    const both = [asking('same'), asking('same')];
    await flush();

    // Act
    release[0]!(Fail(new OracleFailure('it broke')));
    const [first, second] = await Promise.all(both);

    // Assert
    expect([askMeasured.mock.calls.length, first, second]).toMatchObject([
      1,
      { kind: 'failed', review: { cause: 'error', checks: { used: 1 } } },
      { kind: 'failed', review: { cause: 'error', ms: 0 } },
    ]);
    expect(second!.kind === 'failed' && second!.review.checks).toBeFalsy();
  });

  it('asks for itself when the one it waited for is stopped', async () => {
    // Arrange
    const { asking, release, askMeasured } = await held();
    const stop = new AbortController();
    const first = asking('same', stop);
    const second = asking('same');
    await flush();

    // Act
    stop.abort();
    await flush();
    release.at(-1)!(answered([]));

    // Assert
    expect([(await first).kind, (await second).kind, askMeasured.mock.calls.length]).toEqual([
      'failed',
      'none',
      2,
    ]);
  });

  it.each<[string, boolean]>([
    ['while it waits for the other', false],
    ['before it waits', true],
  ])('stops one stopped %s, leaving the other to go on', async (_case, early) => {
    // Arrange
    const { asking, release } = await held();
    const first = asking('same');
    await flush();
    const stop = new AbortController();
    if (early) stop.abort();
    const second = asking('same', stop);

    // Act
    stop.abort();
    const stopped = await second;
    release[0]!(answered([]));

    // Assert
    expect([stopped, (await first).kind]).toMatchObject([
      { kind: 'failed', review: { cause: 'cancelled' } },
      'none',
    ]);
  });

  it('asks under the rules as they are when its turn comes', async () => {
    // Arrange
    const { asking, release, addRule, askMeasured } = await held();
    const all = titles.slice(0, MAX_CHECKS_AT_ONCE + 1).map((title) => asking(title));
    await flush();
    await addRule(BLOCK_RULE, 'block');

    // Act
    for (let index = 0; index < release.length; index += 1) {
      release[index]!(answered(['r2']));
      await flush();
    }

    // Assert
    expect([
      (await all.at(-1)!).kind,
      askMeasured.mock.calls.filter(([asked]) => asked.instruction.includes('run 3')).length,
    ]).toEqual(['block', 1]);
  });
});

describe('RuleReviewer, the checks of a task that repeats', () => {
  it('counts them for each run on its own', async () => {
    // Arrange
    const repeat = {
      instruction: 'Check the inbox',
      everySeconds: 600,
      paused: false,
      runs: 1,
      quietRuns: 0,
    };
    const task = aTask({ repeat });
    const { addRule, check, journal } = await setup({ task });
    await addRule(ASK_RULE);
    for (let index = 0; index < TASK_REVIEW_BUDGET; index += 1)
      await check(aRequest({ title: `command ${index}` }));
    const spent = await check(aRequest({ title: 'one more' }));

    // Act
    journal.save({ ...task, repeat: { ...repeat, runs: 2 } });
    const next = await check(aRequest({ title: 'one more' }));

    // Assert
    expect([spent, next]).toMatchObject([
      { kind: 'failed', review: { cause: 'budget' } },
      { kind: 'none', review: { checks: { used: 1 } } },
    ]);
  });

  it.each([
    ['its schedule is stopped', [undefined]],
    ['its schedule is stopped and set again', [undefined, 0]],
  ])('keeps the count of the run when %s', async (_case, later) => {
    // Arrange
    const repeat = {
      instruction: 'Check the inbox',
      everySeconds: 600,
      paused: false,
      runs: 1,
      quietRuns: 0,
    };
    const task = aTask({ repeat });
    const { addRule, check, journal } = await setup({ task });
    await addRule(ASK_RULE);
    await check(aRequest({ title: 'first' }));

    // Act
    const used = [];
    for (const [index, runs] of later.entries()) {
      journal.save({ ...task, repeat: runs === undefined ? undefined : { ...repeat, runs } });
      used.push(await check(aRequest({ title: `later ${index}` })));
    }

    // Assert
    expect(used).toMatchObject(
      later.map((_runs, index) => ({ review: { checks: { used: index + 2 } } })),
    );
  });

  it.each([
    ['used up before the task repeats', undefined, 0],
    ['used up in a run, and the schedule is then set again', 5, 0],
  ])('starts again with the next run when the checks were %s', async (_case, first, restart) => {
    // Arrange
    const repeat = {
      instruction: 'Check the inbox',
      everySeconds: 600,
      paused: false,
      runs: first ?? 1,
      quietRuns: 0,
    };
    const task = aTask(first === undefined ? {} : { repeat });
    const { addRule, check, journal } = await setup({ task });
    await addRule(ASK_RULE);
    for (let index = 0; index < TASK_REVIEW_BUDGET; index += 1)
      await check(aRequest({ title: `command ${index}` }));
    journal.save({ ...task, repeat: { ...repeat, runs: restart } });
    const spent = await check(aRequest({ title: 'one more' }));

    // Act
    journal.save({ ...task, repeat: { ...repeat, runs: restart + 1 } });
    const next = await check(aRequest({ title: 'one more' }));

    // Assert
    expect([spent, next]).toMatchObject([
      { kind: 'failed', review: { cause: 'budget' } },
      { kind: 'none', review: { checks: { used: 1 } } },
    ]);
  });

  it('counts from the first check of a schedule that has not run yet', async () => {
    // Arrange
    const repeat = {
      instruction: 'Check the inbox',
      everySeconds: 600,
      paused: false,
      runs: 0,
      quietRuns: 0,
    };
    const { addRule, check } = await setup({ task: aTask({ repeat }) });
    await addRule(ASK_RULE);

    // Act
    const first = await check(aRequest({ title: 'first' }));

    // Assert
    expect(first).toMatchObject({ review: { checks: { used: 1 } } });
  });

  it.each([
    ['used up before its schedule is set', undefined],
    ['used up in a run, and the schedule is then set again', 5],
  ])('gives the first run its checks when they were %s', async (_case, first) => {
    // Arrange
    const repeat = {
      instruction: 'Check the inbox',
      everySeconds: 600,
      paused: false,
      runs: first ?? 0,
      quietRuns: 0,
    };
    const task = aTask(first === undefined ? {} : { repeat });
    const { addRule, check, journal } = await setup({ task });
    await addRule(ASK_RULE);
    for (let index = 0; index < TASK_REVIEW_BUDGET; index += 1)
      await check(aRequest({ title: `command ${index}` }));
    // Set, with nothing asked before its first run.
    journal.save({ ...task, repeat: { ...repeat, runs: 0 } });

    // Act
    journal.save({ ...task, repeat: { ...repeat, runs: 1 } });
    const next = await check(aRequest({ title: 'one more' }));

    // Assert
    expect(next).toMatchObject({ kind: 'none', review: { checks: { used: 1 } } });
  });
});
