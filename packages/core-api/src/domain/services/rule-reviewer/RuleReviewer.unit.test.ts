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
import { OracleFailure } from '../../models/OracleFailure';
import type { Rule } from '../../models/Rule';
import { RuleReviewing } from '../../models/RuleReviewing';
import {
  MAX_REVIEW_DETAIL,
  REVIEW_TIMEOUT_MS,
  TASK_REVIEW_BUDGET,
} from '../../models/RuleReviewPolicy';
import { StorageFailure } from '../../models/StorageFailure';
import type { PermissionRequest, Task } from '../../models/Task';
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
    text: JSON.stringify({ rules, reason: 'It publishes.' }),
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

type Setup = {
  readonly task?: Task;
  readonly digest?: TextDigest;
  readonly secrets?: Result<readonly string[], StorageFailure>;
  readonly listSecrets?: OfficeSecrets['list'];
  /** The oracle that asks, when not one whose answers the test gives. */
  readonly oracle?: OfficeOracle;
};

async function setup({
  task = aTask(),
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
  );
  const journal = new TaskJournal(
    new InMemoryRepository<Task>([task]),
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
    new RuleReviewing(models.payloadSecrets),
    oracle ?? mock<OfficeOracle>({ askMeasured }),
    new FixedSettings(),
    mock<OfficeSecrets>({ list: listSecrets }),
    digest,
    ids,
    clock,
    usage,
    journal,
  );
  const addRule = async (text: string, outcome: 'ask' | 'block' = 'ask') => {
    const [rule] = await rules.add({ kind: 'sentence', title: '', text, outcome });
    return rule!;
  };
  const check = (request = aRequest(), signal = new AbortController().signal) =>
    reviewer.check(task, request, 'network', signal);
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
            signal,
          },
        ],
      ]);
    });

    it('sends the action’s title, detail, files and dial row', async () => {
      // Arrange
      const { addRule, check, askMeasured } = await setup();
      await addRule(ASK_RULE);
      const request = aRequest({
        title: 'Publish the package',
        paths: ['/work/orders-api/package.json'],
      });

      // Act
      await check(request);

      // Assert
      const sent = askMeasured.mock.calls[0]![0].instruction;
      expect(sent).toContain('Kind: execute · Dial row: network\n');
      expect(sent).toContain(
        'Title: Publish the package\nDetail:\nnpm publish --access public\nPaths:\n/work/orders-api/package.json\n',
      );
    });

    it.each<[string, string]>([
      ['title', 'It runs Publish the package now.'],
      ['list of files', 'It edits /work/orders-api/package.json.'],
    ])('keeps no reason that quotes the %s it was sent', async (_case, reason) => {
      // Arrange
      const { addRule, check, askMeasured } = await setup();
      await addRule(ASK_RULE);
      askMeasured.mockResolvedValue(
        answered([], { text: JSON.stringify({ rules: ['r1'], reason }) }),
      );

      // Act
      const verdict = await check(
        aRequest({ title: 'Publish the package', paths: ['/work/orders-api/package.json'] }),
      );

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
        review: { verdict: 'none', reason: 'It publishes.', ms: 0 },
      });
    });

    it.each<[string, Result<readonly string[], StorageFailure>, object]>([
      [
        'hides a secret of the office in the reason',
        Ok(['office-secret-1']),
        { reason: 'Sends [hidden].' },
      ],
      [
        'keeps no reason when the office’s secrets cannot be read',
        Fail(new StorageFailure(new Error('disk'))),
        { reasonWithheld: true },
      ],
    ])('%s', async (_case, secrets, shown) => {
      // Arrange
      const { addRule, check, askMeasured } = await setup({ secrets });
      await addRule(ASK_RULE);
      askMeasured.mockResolvedValue(
        answered([], { text: '{"rules":["r1"],"reason":"Sends office-secret-1."}' }),
      );

      // Act
      const verdict = await check();

      // Assert
      expect(verdict.kind === 'ask' && verdict.review).toEqual({
        verdict: 'ask',
        model: 'sonnet',
        ms: 0,
        tokens: { input: 1210, output: 40 },
        ...shown,
      });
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
        review: { verdict: 'failed', cause, ms: 2400 },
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
        review: { verdict: 'failed', cause: 'error', ms: 0 },
      });
    });

    it('fails with the cause error when the office’s secrets reader throws', async () => {
      // Arrange
      const { addRule, check } = await setup({
        listSecrets: async () => {
          throw new Error('disk');
        },
      });
      await addRule(ASK_RULE);

      // Act
      const verdict = await check();

      // Assert
      expect(verdict).toEqual({
        kind: 'failed',
        review: { verdict: 'failed', cause: 'error', ms: 0 },
      });
    });

    it('waits for the office’s secrets no longer than the check has, and then keeps no reason', async () => {
      // Arrange
      vi.useFakeTimers();
      const { addRule, check } = await setup({ listSecrets: () => new Promise(() => undefined) });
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
      expect({ early, verdict }).toMatchObject({
        early: false,
        verdict: { kind: 'none', review: { reasonWithheld: true } },
      });
    });

    it.each<[string, OfficeSecrets['list']]>([
      ['while the office’s secrets are read', () => new Promise(() => undefined)],
      ['just as the office’s secrets are read', async () => Ok([])],
    ])('fails as cancelled when the request is aborted %s', async (_case, list) => {
      // Arrange
      const aborting = new AbortController();
      const { addRule, check } = await setup({
        listSecrets: () => {
          aborting.abort();
          return list();
        },
      });
      await addRule(ASK_RULE);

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
        },
      });
    });

    it('fails as cancelled when the request was already aborted as the secrets are asked for', async () => {
      // Arrange
      const aborting = new AbortController();
      const { addRule, check, askMeasured } = await setup({
        listSecrets: () => new Promise(() => undefined),
      });
      await addRule(ASK_RULE);
      askMeasured.mockImplementation(async () => {
        aborting.abort();
        return answered([]);
      });

      // Act
      const verdict = await check(aRequest(), aborting.signal);

      // Assert
      expect(verdict).toMatchObject({ kind: 'failed', review: { cause: 'cancelled' } });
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
          review: { verdict: 'ask', reason: 'It publishes.', model: 'sonnet', ms: 0, cached: true },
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

    it('asks again for a request whose text may have been cut', async () => {
      // Arrange
      const { addRule, check, askMeasured } = await setup();
      await addRule(ASK_RULE);
      const long = aRequest({ detail: 'x'.repeat(MAX_REVIEW_DETAIL) });
      await check(long);

      // Act
      await check(long);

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

    it('fails when the rules change again while it asks again', async () => {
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
        verdict: { kind: 'failed', review: { verdict: 'failed', cause: 'error', ms: 0 } },
        calls: 2,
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
        verdict: { kind: 'failed', review: { verdict: 'failed', cause: 'budget', ms: 0 } },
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
        text: '{"rules":[],"reason":"x"}',
      });
      runtime.lastSession.finishTurn();
      const verdict = await checking;

      // Assert
      expect(verdict).toEqual({
        kind: 'failed',
        review: { verdict: 'failed', cause: 'error', ms: 0 },
      });
    });
  });

  describe('error handling, the budget', () => {
    it('counts a check as it is asked, so checks at once never exceed it', async () => {
      // Arrange
      const { addRule, check, askMeasured } = await setup();
      await addRule(ASK_RULE);
      const release: ((value: Answered) => void)[] = [];
      askMeasured.mockImplementation(
        () => new Promise<Answered>((resolve) => release.push(resolve)),
      );
      const all = Array.from({ length: TASK_REVIEW_BUDGET + 1 }, (_, index) =>
        check(aRequest({ title: `command ${index}` })),
      );

      // Act
      const asked = release.length;
      for (const resolve of release) resolve(answered([]));
      const verdicts = await Promise.all(all);

      // Assert
      expect({ asked, last: verdicts.at(-1) }).toEqual({
        asked: TASK_REVIEW_BUDGET,
        last: { kind: 'failed', review: { verdict: 'failed', cause: 'budget', ms: 0 } },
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
        verdict: { kind: 'failed', review: { verdict: 'failed', cause: 'budget', ms: 0 } },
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
        over: { kind: 'failed', review: { verdict: 'failed', cause: 'budget', ms: 0 } },
        known: 'none',
        calls: TASK_REVIEW_BUDGET,
      });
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
      const asked = release.length;
      release[1]!(answered(['r1']));
      release[0]!(answered([]));

      // Assert
      expect({ asked, kinds: (await Promise.all(both)).map((verdict) => verdict.kind) }).toEqual({
        asked: 2,
        kinds: ['none', 'ask'],
      });
    });

    it.each([
      ['the stricter answers first', ['r1'], []],
      ['the stricter answers last', [], ['r1']],
    ])(
      'asks twice for the same request and keeps the stricter decision when %s',
      async (_case, first, second) => {
        // Arrange
        const { addRule, check, askMeasured } = await setup();
        await addRule(ASK_RULE);
        askMeasured.mockResolvedValueOnce(answered(first)).mockResolvedValueOnce(answered(second));
        await Promise.all([check(), check()]);

        // Act
        const next = await check();

        // Assert
        expect({ kind: next.kind, calls: askMeasured.mock.calls.length }).toEqual({
          kind: 'ask',
          calls: 2,
        });
      },
    );
  });

  describe('happy path, two checks of one request at once under rules of both kinds', () => {
    it.each([
      ['block then none', ['r2'], []],
      ['block then ask', ['r2'], ['r1']],
      ['ask then block', ['r1'], ['r2']],
    ])(
      'gives the block to the later one and to the next, answered %s',
      async (_case, first, second) => {
        // Arrange
        const { addRule, check, askMeasured } = await setup();
        await addRule(ASK_RULE);
        await addRule(BLOCK_RULE, 'block');
        const release: ((value: Answered) => void)[] = [];
        askMeasured.mockImplementation(
          () => new Promise<Answered>((resolve) => release.push(resolve)),
        );
        const [one, two] = [check(), check()];
        release[0]!(answered(first));
        await one;
        release[1]!(answered(second));

        // Act
        const later = await two;
        const next = await check();

        // Assert
        expect([later.kind, next.kind, askMeasured.mock.calls.length]).toEqual([
          'block',
          'block',
          2,
        ]);
      },
    );
  });

  describe('happy path, a stricter decision kept while a check ran', () => {
    it.each<[string, Partial<OracleAnswer>, object]>([
      [
        'the harness names its model and tokens',
        {
          modelId: 'haiku',
          tokens: { input: 1, output: 2, cachedRead: 3, cachedWrite: 4, total: 10 },
        },
        { model: 'haiku', tokens: { input: 8, output: 2 } },
      ],
      ['the harness gives neither', { modelId: undefined, tokens: undefined }, {}],
    ])(
      'gives the kept verdict and rule with what this check cost, when %s',
      async (_case, cost, shown) => {
        // Arrange
        const { addRule, check, askMeasured, clock } = await setup();
        const rule = await addRule(ASK_RULE);
        const release: ((value: Answered) => void)[] = [];
        askMeasured.mockImplementation(
          () => new Promise<Answered>((resolve) => release.push(resolve)),
        );
        const [one, two] = [check(), check()];
        release[0]!(answered(['r1']));
        await one;
        clock.set(LATER);

        // Act
        release[1]!(answered([], cost));
        const later = await two;

        // Assert
        expect(later).toEqual({
          kind: 'ask',
          rule,
          review: { verdict: 'ask', reason: 'It publishes.', ms: 2400, ...shown },
        });
      },
    );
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
