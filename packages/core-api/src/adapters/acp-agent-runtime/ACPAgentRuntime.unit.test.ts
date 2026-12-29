import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AgentActivity } from '@cubo/contract/kernel/AgentActivity';
import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import { aHarness } from '../../../test/builders';
import type { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import { AgentRequestFailure } from '../../domain/models/AgentRequestFailure';
import { AgentTurnFailure } from '../../domain/models/AgentTurnFailure';
import { BUILT_IN_SKILLS } from '../../domain/models/BuiltInSkills';
import type { Harness } from '../../domain/models/Harness';
import { HarnessAuthenticationFailure } from '../../domain/models/HarnessAuthenticationFailure';
import { HarnessUnavailableFailure } from '../../domain/models/HarnessUnavailableFailure';
import type { PermissionDecision } from '../../domain/models/PermissionPolicy';
import type { ReviewInput } from '../../domain/models/ReviewInput';
import { SkillFiles } from '../../domain/models/SkillFiles';
import type { AgentPermissionRequest, PermissionRequest } from '../../domain/models/Task';
import { TerminalFailure } from '../../domain/models/TerminalFailure';
import { TerminalNotFoundFailure } from '../../domain/models/TerminalNotFoundFailure';
import { ToollessRefusedFailure } from '../../domain/models/ToollessRefusedFailure';
import type { AgentTerminals, SessionRequest } from '../../domain/ports/AgentRuntime';
import type { ScratchSpace } from '../../domain/ports/ScratchSpace';
import { ACPConnector } from '../acp-connector/ACPConnector';
import { ACPErrors } from '../acp-errors/ACPErrors';
import { ACPToolServers, type ToolShim } from '../acp-tool-servers/ACPToolServers';
import { ACPTranslation } from '../acp-translation/ACPTranslation';
import { AGENT_EXIT_WAIT_MS, AgentProcess } from '../agent-process/AgentProcess';
import type { McpShimLocator } from '../mcp-shim-locator/McpShimLocator';
import { NodeRuntime } from '../node-runtime/NodeRuntime';
import { NodeScratchSpace } from '../node-scratch-space/NodeScratchSpace';
import {
  ACPAgentRuntime,
  CHECK_TIMEOUT_MS,
  REPLACED_INSTRUCTIONS_HEADER,
  STATUS_TIMEOUT_MS,
} from './ACPAgentRuntime';
import { LaunchResolver } from './LaunchResolver';

const FIXTURE = join(__dirname, '../../../test/fixtures/fake-acp-agent.mts');

function fakeHarness(env: Record<string, string> = {}): Harness {
  return aHarness({
    launch: { kind: 'command', command: process.execPath, args: [FIXTURE] },
    env,
  });
}

type Recorder = {
  readonly activities: AgentActivity[];
  readonly permissions: Omit<PermissionRequest, 'requestedAt'>[];
  reaches: number;
};

function request(
  harness: Harness,
  overrides: Partial<SessionRequest> = {},
  answer?: PermissionDecision,
) {
  const recorder: Recorder = { activities: [], permissions: [], reaches: 0 };
  const sessionRequest: SessionRequest = {
    harness,
    cwd: process.cwd(),
    instructions: 'You are Rita.',
    listener: {
      onActivity: (activity) => recorder.activities.push(activity),
      onReach: () => {
        recorder.reaches += 1;
      },
      onPermission: async (permission) => {
        recorder.permissions.push(permission);
        return answer ?? { outcome: 'cancelled' };
      },
    },
    ...overrides,
  };
  return { sessionRequest, recorder };
}

const runtimes: ACPAgentRuntime[] = [];

/** The office's data folder, under which a check or a terminal sign-in has its scratch folder. */
let office: string;

beforeEach(() => {
  office = realpathSync(mkdtempSync(join(tmpdir(), 'cubo-acp-office-')));
});

/** A runtime with a terminal sign-in that gives up soon. */
class ImpatientRuntime extends ACPAgentRuntime {
  protected override readonly loginTimeoutMs = 300;
}

function officeScratch(): NodeScratchSpace {
  return new NodeScratchSpace(
    mock<OfficeDataFolder>({ globalPath: (...segments: string[]) => join(office, ...segments) }),
  );
}

/** Whether a process with this id is still there. */
function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** Waits, without the clock, for what a real process does. */
async function until(happened: () => boolean): Promise<void> {
  while (!happened()) await new Promise((resolve) => setImmediate(resolve));
}

function newRuntime(
  shim?: ToolShim,
  Runtime: typeof ACPAgentRuntime = ACPAgentRuntime,
  launches: LaunchResolver = new LaunchResolver(new NodeRuntime()),
  scratch: ScratchSpace = officeScratch(),
): ACPAgentRuntime {
  const errors = new ACPErrors();
  const translation = new ACPTranslation();
  const runtime = new Runtime(
    new ACPConnector(errors, translation),
    launches,
    new ACPToolServers(mock<McpShimLocator>({ shim: () => shim })),
    translation,
    errors,
    scratch,
  );
  runtimes.push(runtime);
  return runtime;
}

async function opened(
  runtime: ACPAgentRuntime,
  harness: Harness,
  overrides: Partial<SessionRequest> = {},
  answer?: PermissionDecision,
) {
  const { sessionRequest, recorder } = request(harness, overrides, answer);
  const [session, failure] = await runtime.openSession(sessionRequest);
  if (!session) throw new Error(`Could not open a session: ${failure?.message}`);
  return { session, recorder };
}

function messages(recorder: Recorder): string[] {
  return recorder.activities.flatMap((activity) =>
    activity.type === 'message' ? [activity.text] : [],
  );
}

afterEach(async () => {
  await Promise.all(runtimes.splice(0).map((runtime) => runtime.shutdown()));
  rmSync(office, { recursive: true, force: true });
});

describe('ACPAgentRuntime', () => {
  describe('the fake agent obeys only a last-line `fake:` command', () => {
    /** The skills section the office puts in a person's prompt, from the built-in skills: "a failing test", "slowness"… */
    function officeSkillsSection(): string {
      const skillFiles = new SkillFiles();
      const skills = BUILT_IN_SKILLS.flatMap((builtIn) => {
        const [skill] = skillFiles.skillFrom(builtIn.text, '2026-12-21T00:00:00.000Z');
        return skill ? [skill] : [];
      });
      return skillFiles.skillsSection(skills) ?? '';
    }

    it('echoes a turn prompt that carries the office skills list, which says "a failing test"', async () => {
      // Arrange
      const { session, recorder } = await opened(newRuntime(), fakeHarness());
      const skills = officeSkillsSection();
      const prompt = `${skills}\n\nFix the cart total.`;

      // Act
      const [end, failure] = await session.prompt([{ type: 'text', text: prompt }]);

      // Assert
      expect(skills).toContain('a failing test');
      expect({ failure, stopReason: end?.stopReason }).toEqual({
        failure: undefined,
        stopReason: 'end_turn',
      });
      expect(messages(recorder).join('')).toContain('prompt ## Your skills');
    });

    it.each([
      [
        'the old words in plain text',
        'Please fail fast, slow down, ask permission, never crash, refuse stray late-update.',
      ],
      [
        'a colleague report',
        'Ada finished the sub-task "Tests" and reports:\n\nThe failing test now passes.',
      ],
      ['a command that is not on the last line', 'fake: fail\nThen tell me how it went.'],
      ['a command not at the start of its line', 'Please run fake: fail'],
      ['an old bare form', 'fail'],
    ])('echoes %s without failing', async (_, text) => {
      // Arrange
      const { session, recorder } = await opened(newRuntime(), fakeHarness());

      // Act
      const [end, failure] = await session.prompt([{ type: 'text', text }]);

      // Assert
      expect({ failure, stopReason: end?.stopReason }).toEqual({
        failure: undefined,
        stopReason: 'end_turn',
      });
      expect(messages(recorder).join('')).toContain(`prompt ${text}`);
    });

    it('fails a turn whose last line is `fake: fail`, after the office text before it', async () => {
      // Arrange
      const { session } = await opened(newRuntime(), fakeHarness());

      // Act
      const [, failure] = await session.prompt([
        { type: 'text', text: `${officeSkillsSection()}\n\nfake: fail` },
      ]);

      // Assert
      expect(failure).toEqual(new AgentTurnFailure('Internal error: The fake agent failed'));
    });

    it('ends a turn whose last line is `fake: refuse` as a refusal', async () => {
      // Arrange
      const { session } = await opened(newRuntime(), fakeHarness());

      // Act
      const [end] = await session.prompt([{ type: 'text', text: 'fake: refuse' }]);

      // Assert
      expect(end?.stopReason).toBe('refusal');
    });

    it('fails a turn with a `fake:` command it does not know, rather than echo it', async () => {
      // Arrange
      const { session } = await opened(newRuntime(), fakeHarness());

      // Act
      const [, failure] = await session.prompt([{ type: 'text', text: 'fake: explode now' }]);

      // Assert
      expect(failure?.message).toContain('Unknown fake agent command: explode now');
    });
  });

  describe('happy path', () => {
    it('opens a session with the instructions as a system prompt and streams a turn', async () => {
      const { session, recorder } = await opened(newRuntime(), fakeHarness());

      const [end] = await session.prompt([{ type: 'text', text: 'hello' }]);

      expect(end).toEqual({
        stopReason: 'end_turn',
        tokens: { input: 40, output: 20, cachedRead: 0, cachedWrite: 50, total: 110 },
      });
      expect(session).toEqual(expect.objectContaining({ id: 'fake-session-1', resumed: false }));
      expect(session.controls).toEqual({
        modes: [
          { id: 'ask', name: 'Ask' },
          { id: 'plan', name: 'Plan' },
          { id: 'auto', name: 'Auto' },
        ],
        currentModeId: 'ask',
        models: [
          { id: 'fast', name: 'Fast' },
          { id: 'smart', name: 'Smart' },
        ],
        currentModelId: 'fast',
      });
      expect(recorder.activities).toEqual([
        { type: 'plan', items: [{ content: 'Answer', status: 'completed', priority: 'medium' }] },
        {
          type: 'message',
          role: 'agent',
          messageId: 'm-1',
          text: 'turn 1 | mode ask | system You are Rita. | prompt hello',
        },
        { type: 'usage', usage: { used: 100, size: 1000 } },
      ]);
    });

    it('streams as many message chunks, tool calls and usage updates per prompt as FAKE_ACP_STREAM asks', async () => {
      // Arrange
      const { session, recorder } = await opened(
        newRuntime(),
        fakeHarness({ FAKE_ACP_STREAM: '5,3,2' }),
      );

      // Act
      await session.prompt([{ type: 'text', text: 'one' }]);
      await session.prompt([{ type: 'text', text: 'two' }]);

      // Assert: each turn streams 5 chunks, 3 tools and 2 usages, then answers as always (one more message and usage).
      const count = (type: string) =>
        recorder.activities.filter((activity) => activity.type === type).length;
      expect({ messages: count('message'), tools: count('tool'), usages: count('usage') }).toEqual({
        messages: 12,
        tools: 6,
        usages: 6,
      });
    });

    it('pauses FAKE_ACP_STREAM_MS between the streamed updates', async () => {
      // Arrange
      const { session } = await opened(
        newRuntime(),
        fakeHarness({ FAKE_ACP_STREAM: '3,0,0', FAKE_ACP_STREAM_MS: '40' }),
      );
      const started = performance.now();

      // Act
      await session.prompt([{ type: 'text', text: 'one' }]);

      // Assert: three pauses of 40 ms, give or take a timer's early millisecond.
      expect(performance.now() - started).toBeGreaterThanOrEqual(110);
    });

    it('streams nothing for negative FAKE_ACP_STREAM counts and does not pause for a negative FAKE_ACP_STREAM_MS', async () => {
      // Arrange
      const { session, recorder } = await opened(
        newRuntime(),
        fakeHarness({ FAKE_ACP_STREAM: '-4,1,-2', FAKE_ACP_STREAM_MS: '-50' }),
      );

      // Act
      await session.prompt([{ type: 'text', text: 'one' }]);

      // Assert: only the one tool call streams, then the usual answer (one message and one usage).
      const count = (type: string) =>
        recorder.activities.filter((activity) => activity.type === type).length;
      expect({ messages: count('message'), tools: count('tool'), usages: count('usage') }).toEqual({
        messages: 1,
        tools: 1,
        usages: 1,
      });
    });

    it('puts the instructions before the first prompt when the agent takes no system prompt', async () => {
      const { session, recorder } = await opened(
        newRuntime(),
        fakeHarness({ FAKE_ACP_SYSTEM_PROMPT: '0' }),
      );

      await session.prompt([{ type: 'text', text: 'one' }]);
      await session.prompt([
        { type: 'text', text: 'two ' },
        { type: 'image', mimeType: 'image/png', data: 'AAAA' },
      ]);

      expect(messages(recorder)).toEqual([
        'turn 1 | mode ask | system - | prompt You are Rita.\n\n---\n\none',
        'turn 2 | mode ask | system - | prompt two [image]',
      ]);
    });

    it('asks the office for permission and passes the answer back', async () => {
      const { session, recorder } = await opened(
        newRuntime(),
        fakeHarness(),
        {},
        { outcome: 'selected', optionId: 'allow' },
      );

      await session.prompt([{ type: 'text', text: 'fake: permission' }]);

      expect(recorder.permissions).toEqual([
        {
          id: 'tool-1',
          title: 'Run tests',
          toolKind: 'execute',
          options: [
            { id: 'allow', name: 'Allow', kind: 'allow_once' },
            { id: 'reject', name: 'Reject', kind: 'reject_once' },
          ],
        },
      ]);
      expect(messages(recorder)).toEqual(['Tests pass.']);
    });

    it('hands over the full text of a permission request beside it, never on it', async () => {
      // Arrange
      const reviewInputs: (ReviewInput | undefined)[] = [];
      const requests: object[] = [];
      const { sessionRequest } = request(fakeHarness());
      const [session] = await newRuntime().openSession({
        ...sessionRequest,
        listener: {
          ...sessionRequest.listener,
          onPermission: async (permission, reviewInput) => {
            requests.push(permission);
            reviewInputs.push(reviewInput);
            return { outcome: 'cancelled' };
          },
        },
      });

      // Act
      await session!.prompt([{ type: 'text', text: 'fake: permission' }]);

      // Assert
      expect(reviewInputs).toEqual([{ title: 'Run tests' }]);
      expect(requests).not.toContainEqual(expect.objectContaining({ input: expect.anything() }));
    });

    it('hands over both the command words and the full text of a command request', async () => {
      // Arrange
      const reviewInputs: (ReviewInput | undefined)[] = [];
      const requests: object[] = [];
      const { sessionRequest } = request(fakeHarness());
      const [session] = await newRuntime().openSession({
        ...sessionRequest,
        listener: {
          ...sessionRequest.listener,
          onPermission: async (permission, reviewInput) => {
            requests.push(permission);
            reviewInputs.push(reviewInput);
            return { outcome: 'cancelled' };
          },
        },
      });

      // Act
      await session!.prompt([{ type: 'text', text: 'fake: command-permission' }]);

      // Assert
      expect(requests).toEqual([expect.objectContaining({ command: 'git push' })]);
      expect(reviewInputs).toEqual([{ title: 'Publish', input: { command: 'git push' } }]);
    });

    it('reads the change from the call’s earlier report when the request leaves it out', async () => {
      // Arrange
      const cards: string[] = [];
      const reviewInputs: (ReviewInput | undefined)[] = [];
      const { sessionRequest } = request(fakeHarness());
      const [session] = await newRuntime().openSession({
        ...sessionRequest,
        listener: {
          ...sessionRequest.listener,
          onPermission: async (permission, reviewInput) => {
            cards.push(permission.title);
            reviewInputs.push(reviewInput);
            return { outcome: 'cancelled' };
          },
        },
      });

      // Act
      await session!.prompt([{ type: 'text', text: 'fake: bare-permission' }]);

      // Assert
      expect(cards).toEqual(['Edit files']);
      expect(reviewInputs).toEqual([
        {
          title: 'Edit files',
          content: [{ type: 'diff', path: '/work/a.ts', oldText: 'a', newText: 'b' }],
        },
      ]);
    });

    it('says that a change reported earlier was too long to keep', async () => {
      // Arrange
      const reviewInputs: (ReviewInput | undefined)[] = [];
      const asked: AgentPermissionRequest[] = [];
      const { sessionRequest } = request(fakeHarness());
      const [session] = await newRuntime().openSession({
        ...sessionRequest,
        listener: {
          ...sessionRequest.listener,
          onPermission: async (permission, reviewInput) => {
            asked.push(permission);
            reviewInputs.push(reviewInput);
            return { outcome: 'cancelled' };
          },
        },
      });

      // Act
      await session!.prompt([{ type: 'text', text: 'fake: long-permission' }]);

      // Assert
      expect(reviewInputs).toEqual([{ title: 'Edit files', tooLong: true }]);
      expect(asked).toMatchObject([{ title: 'Edit files', partlyUnread: true }]);
    });

    it('lets go of what was reported once the turn ends', async () => {
      // Arrange
      const reviewInputs: (ReviewInput | undefined)[] = [];
      const { sessionRequest } = request(fakeHarness());
      const [session] = await newRuntime().openSession({
        ...sessionRequest,
        listener: {
          ...sessionRequest.listener,
          onPermission: async (_permission, reviewInput) => {
            reviewInputs.push(reviewInput);
            return { outcome: 'cancelled' };
          },
        },
      });
      await session!.prompt([{ type: 'text', text: 'fake: report-change' }]);

      // Act
      await session!.prompt([{ type: 'text', text: 'fake: ask-about-change' }]);

      // Assert
      expect(reviewInputs).toEqual([{ title: 'Permission requested' }]);
    });

    it('asks the office an agent’s question with options and sends the pick back as the answer', async () => {
      const { session, recorder } = await opened(
        newRuntime(),
        fakeHarness(),
        {},
        { outcome: 'selected', optionId: 'choice:1' },
      );

      await session.prompt([{ type: 'text', text: 'fake: elicit one' }]);

      expect(recorder.permissions).toEqual([
        {
          id: 'question:colour',
          title: 'Which colour?',
          detail: 'Colour',
          question: true,
          options: [
            { id: 'choice:0', name: 'red', kind: 'allow_once' },
            { id: 'choice:1', name: 'blue', kind: 'allow_once' },
            { id: 'office:decline', name: 'Decline', kind: 'reject_once' },
          ],
        },
      ]);
      expect(messages(recorder)).toEqual(['{"action":"accept","content":{"colour":"blue"}}']);
    });

    it('asks the office an agent’s question with the choice its form picks by default as the recommended one', async () => {
      // Arrange
      const { session, recorder } = await opened(
        newRuntime(),
        fakeHarness(),
        {},
        { outcome: 'selected', optionId: 'choice:0' },
      );

      // Act
      await session.prompt([{ type: 'text', text: 'fake: elicit default' }]);

      // Assert
      expect(recorder.permissions.map((request) => request.options)).toEqual([
        [
          { id: 'choice:0', name: 'red', kind: 'allow_once' },
          { id: 'choice:1', name: 'blue', kind: 'allow_once', recommended: true },
          { id: 'office:decline', name: 'Decline', kind: 'reject_once' },
        ],
      ]);
      expect(messages(recorder)).toEqual(['{"action":"accept","content":{"colour":"red"}}']);
    });

    it.each([
      ['a form it cannot show', 'fake: elicit two'],
      ['a session it does not know', 'fake: elicit stray'],
      ['no session at all', 'fake: elicit request'],
    ])('declines a question from %s without asking', async (_, text) => {
      const { session, recorder } = await opened(newRuntime(), fakeHarness());

      await session.prompt([{ type: 'text', text }]);

      expect({ asked: recorder.permissions, said: messages(recorder) }).toEqual({
        asked: [],
        said: ['{"action":"decline"}'],
      });
    });

    describe('terminals', () => {
      function terminalsThat(failing?: 'create' | 'output' | 'release') {
        const calls: unknown[] = [];
        const terminals: AgentTerminals = {
          create: async (run) => {
            calls.push(['create', run]);
            return failing === 'create' ? Fail(new TerminalFailure('no shell')) : Ok('tab-1');
          },
          output: (id) => {
            calls.push(['output', id]);
            if (failing === 'output') return Fail(new TerminalNotFoundFailure(id));
            return Ok({ output: 'built\n', truncated: false, exited: true, exitCode: 0 });
          },
          waitForExit: async (id) => {
            calls.push(['wait', id]);
            return Ok({ exitCode: 0 });
          },
          kill: (id) => {
            calls.push(['kill', id]);
            return Ok(undefined);
          },
          release: (id) => {
            calls.push(['release', id]);
            return failing === 'release' ? Fail(new TerminalNotFoundFailure(id)) : Ok(undefined);
          },
        };
        return { calls, terminals };
      }

      it('runs the agent’s commands in the office’s terminals and tells it what they printed', async () => {
        const { calls, terminals } = terminalsThat();
        const { session, recorder } = await opened(newRuntime(), fakeHarness(), { terminals });

        await session.prompt([{ type: 'text', text: 'fake: term build' }]);

        expect({ calls, said: messages(recorder) }).toEqual({
          calls: [
            [
              'create',
              {
                command: 'npm',
                args: ['run', 'build'],
                env: { CI: '1' },
                words: {
                  command: 'npm',
                  commandContext: ['npm run build', '["run","build"]'],
                },
                outputByteLimit: 1000,
              },
            ],
            ['kill', 'tab-1'],
            ['wait', 'tab-1'],
            ['output', 'tab-1'],
            ['release', 'tab-1'],
          ],
          said: [
            JSON.stringify({
              terminalId: 'tab-1',
              exit: { exitCode: 0 },
              output: { output: 'built\n', truncated: false, exitStatus: { exitCode: 0 } },
            }),
          ],
        });
      });

      it.each([
        ['a session without terminals', undefined],
        ['a terminal that cannot open', 'create' as const],
        ['output it cannot read', 'output' as const],
        ['a call that fails', 'release' as const],
      ])('refuses the agent for %s', async (_, failing) => {
        const { terminals } = terminalsThat(failing);
        const { session, recorder } = await opened(
          newRuntime(),
          fakeHarness(),
          failing === undefined ? {} : { terminals },
        );

        await session.prompt([{ type: 'text', text: 'fake: term build' }]);

        expect(messages(recorder)[0]).toMatch(/^refused: /);
      });
    });

    it('changes the mode and the model', async () => {
      const { session, recorder } = await opened(newRuntime(), fakeHarness());

      const [, modeFailure] = await session.setMode('plan');
      const [, modelFailure] = await session.setModel('smart');
      await session.prompt([{ type: 'text', text: 'hi' }]);

      expect(modeFailure).toBeUndefined();
      expect(modelFailure).toBeUndefined();
      expect(recorder.activities[0]).toEqual({
        type: 'controls',
        controls: {
          models: [
            { id: 'fast', name: 'Fast' },
            { id: 'smart', name: 'Smart' },
          ],
          currentModelId: 'smart',
          efforts: [],
        },
      });
      expect(messages(recorder)).toEqual(['turn 1 | mode plan | system You are Rita. | prompt hi']);
    });

    it('keeps the mode the harness says it is in, when it is not the one asked for', async () => {
      // Arrange
      const harness = fakeHarness({ FAKE_ACP_MODE_CONFIG: '1', FAKE_ACP_MODE_KEPT: '1' });
      const { session } = await opened(newRuntime(), harness);

      // Act
      const [, failure] = await session.setMode('ask');

      // Assert
      expect({ failure, mode: session.controls.currentModeId }).toEqual({
        failure: undefined,
        mode: 'auto',
      });
    });

    it('reports a change of mode the harness refuses, and keeps the mode it had', async () => {
      // Arrange
      const { session } = await opened(newRuntime(), fakeHarness({ FAKE_ACP_MODE_CONFIG: '1' }));

      // Act
      const [, failure] = await session.setMode('broken');

      // Assert
      expect({ failed: Boolean(failure), mode: session.controls.currentModeId }).toEqual({
        failed: true,
        mode: 'ask',
      });
    });

    it.each([
      ['a terminal it was not given', 'fake: term test'],
      ['a form question nobody can be asked', 'fake: elicit two'],
      ['a subagent’s session', 'fake: subagent'],
    ])('tells the listener of %s', async (_case, command) => {
      // Arrange
      const { session, recorder } = await opened(newRuntime(), fakeHarness());

      // Act
      await session.prompt([{ type: 'text', text: command }]);

      // Assert
      expect(recorder.reaches).toBeGreaterThan(0);
    });

    it('reflects a successful mode and model change in its own controls', async () => {
      // Arrange
      const { session } = await opened(newRuntime(), fakeHarness());

      // Act
      await session.setMode('plan');
      await session.setModel('smart');

      // Assert
      expect({
        mode: session.controls.currentModeId,
        model: session.controls.currentModelId,
      }).toEqual({
        mode: 'plan',
        model: 'smart',
      });
    });

    it('leaves its controls unchanged when a model change is refused', async () => {
      // Arrange
      const { session } = await opened(newRuntime(), fakeHarness());

      // Act
      await session.setModel('broken');

      // Assert
      expect(session.controls.currentModelId).toBe('fast');
    });

    it('cancels a running turn', async () => {
      const { session } = await opened(newRuntime(), fakeHarness());

      const turn = session.prompt([{ type: 'text', text: 'fake: slow' }]);
      await new Promise((resolve) => setTimeout(resolve, 50));
      await session.cancel();

      expect(await turn).toEqual([{ stopReason: 'cancelled' }, undefined]);
    });

    it('runs several sessions of a harness in one agent process', async () => {
      const runtime = newRuntime();

      const first = await opened(runtime, fakeHarness());
      const second = await opened(runtime, fakeHarness());

      expect([first.session.id, second.session.id]).toEqual(['fake-session-1', 'fake-session-2']);
    });

    it('keeps the agent process while another session uses it', async () => {
      const runtime = newRuntime();
      const first = await opened(runtime, fakeHarness());
      const second = await opened(runtime, fakeHarness());

      await first.session.close();
      const [end] = await second.session.prompt([{ type: 'text', text: 'still here' }]);

      expect(end).toEqual({
        stopReason: 'end_turn',
        tokens: { input: 40, output: 20, cachedRead: 0, cachedWrite: 50, total: 110 },
      });
    });

    it('starts one agent process for sessions opening at the same time', async () => {
      const runtime = newRuntime();

      const [first, second] = await Promise.all([
        runtime.openSession(request(fakeHarness()).sessionRequest),
        runtime.openSession(request(fakeHarness()).sessionRequest),
      ]);

      expect([first[0]!.id, second[0]!.id]).toEqual(['fake-session-1', 'fake-session-2']);
    });

    it('keeps the agent process for a session still opening when the last open one closes', async () => {
      // Arrange
      const runtime = newRuntime();
      const slow = fakeHarness({ FAKE_ACP_NEW_DELAY_MS: '300' });
      const first = await opened(runtime, slow);

      // Act
      const opening = runtime.openSession(request(slow).sessionRequest);
      await first.session.close();
      const [second, failure] = await opening;
      const [end] = second
        ? await second.prompt([{ type: 'text', text: 'still here' }])
        : [undefined];

      // Assert
      expect({ id: second?.id, failure, stopReason: end?.stopReason }).toEqual({
        id: 'fake-session-2',
        failure: undefined,
        stopReason: 'end_turn',
      });
    });

    it('stops the agent process when the only session opening on it fails', async () => {
      // Arrange
      const folder = mkdtempSync(join(tmpdir(), 'cubo-acp-pid-'));
      const pidFile = join(folder, 'agent.pid');
      const harness = fakeHarness({ FAKE_ACP_NEW_FAILS: '1', FAKE_ACP_PID_FILE: pidFile });
      const isRunning = (pid: number) => {
        try {
          process.kill(pid, 0);
          return true;
        } catch {
          return false;
        }
      };

      try {
        // Act
        const [session, failure] = await newRuntime().openSession(request(harness).sessionRequest);
        const pid = Number(readFileSync(pidFile, 'utf8'));
        await vi.waitFor(() => expect(isRunning(pid)).toBe(false), { timeout: 4_500 });

        // Assert
        expect({ session, failure: failure?.message, running: isRunning(pid) }).toEqual({
          session: undefined,
          failure: expect.stringContaining('No sessions today'),
          running: false,
        });
      } finally {
        rmSync(folder, { recursive: true, force: true });
      }
    });

    it('keeps the agent process for a session opening beside one that fails', async () => {
      // Arrange
      const runtime = newRuntime();
      const harness = fakeHarness({ FAKE_ACP_NEW_FAILS: 'first', FAKE_ACP_NEW_DELAY_MS: '300' });

      // Act
      const [[failed, failure], [second]] = await Promise.all([
        runtime.openSession(request(harness).sessionRequest),
        runtime.openSession(request(harness).sessionRequest),
      ]);
      const [end] = second
        ? await second.prompt([{ type: 'text', text: 'still here' }])
        : [undefined];

      // Assert
      expect({
        failed,
        failure: failure?.message,
        id: second?.id,
        stopReason: end?.stopReason,
      }).toEqual({
        failed: undefined,
        failure: expect.stringContaining('No sessions today'),
        id: 'fake-session-1',
        stopReason: 'end_turn',
      });
    });

    it('stops the agent process once its last session closes', async () => {
      const runtime = newRuntime();
      const { session } = await opened(runtime, fakeHarness());

      await session.close();
      const next = await opened(runtime, fakeHarness());

      expect(next.session.id).toBe('fake-session-1');
    });

    it('resumes a saved session', async () => {
      const { session, recorder } = await opened(newRuntime(), fakeHarness(), {
        resumeSessionId: 'fake-session-9',
      });

      await session.prompt([{ type: 'text', text: 'again' }]);

      expect(session).toEqual(expect.objectContaining({ id: 'fake-session-9', resumed: true }));
      expect(messages(recorder)).toEqual([
        'turn 1 | mode ask | system You are Rita. | prompt again',
      ]);
    });

    it('does not hand a resumed session what the agent sent its earlier life after it closed', async () => {
      // Arrange
      const runtime = newRuntime();
      // Another session keeps the agent's process, so the resumed one opens on the same connection.
      await opened(runtime, fakeHarness());
      const { session } = await opened(runtime, fakeHarness());
      await session.prompt([{ type: 'text', text: 'fake: late-update' }]);
      await session.close();
      await new Promise((resolve) => setTimeout(resolve, 250));

      // Act
      const { session: resumed, recorder } = await opened(runtime, fakeHarness(), {
        resumeSessionId: session.id,
      });

      // Assert
      expect({
        resumed: resumed.resumed,
        usage: recorder.activities.filter((each) => each.type === 'usage'),
      }).toEqual({
        resumed: true,
        usage: [],
      });
    });

    it('loads a saved session without replaying its history into the office', async () => {
      const { session, recorder } = await opened(
        newRuntime(),
        fakeHarness({ FAKE_ACP_LOAD: '1', FAKE_ACP_SYSTEM_PROMPT: '0' }),
        {
          resumeSessionId: 'fake-session-9',
        },
      );

      await session.prompt([{ type: 'text', text: 'again' }]);

      expect(session).toEqual(expect.objectContaining({ id: 'fake-session-9', resumed: true }));
      expect(session.controls.models).toEqual([]);
      expect(messages(recorder)).toEqual(['turn 1 | mode ask | system - | prompt again']);
    });

    it('puts changed instructions before the next prompt, once, when a resumed session takes no system prompt', async () => {
      // Arrange
      const { session, recorder } = await opened(
        newRuntime(),
        fakeHarness({ FAKE_ACP_LOAD: '1', FAKE_ACP_SYSTEM_PROMPT: '0' }),
        { resumeSessionId: 'fake-session-9', instructionsChanged: true },
      );

      // Act
      await session.prompt([{ type: 'text', text: 'one' }]);
      await session.prompt([{ type: 'text', text: 'two' }]);

      // Assert
      expect(messages(recorder)).toEqual([
        `turn 1 | mode ask | system - | prompt ${REPLACED_INSTRUCTIONS_HEADER}\n\nYou are Rita.\n\n---\n\none`,
        'turn 2 | mode ask | system - | prompt two',
      ]);
    });

    it('adds no preamble to a resumed session whose instructions did not change', async () => {
      // Arrange
      const { session, recorder } = await opened(
        newRuntime(),
        fakeHarness({ FAKE_ACP_LOAD: '1', FAKE_ACP_SYSTEM_PROMPT: '0' }),
        { resumeSessionId: 'fake-session-9', instructionsChanged: false },
      );

      // Act
      await session.prompt([{ type: 'text', text: 'one' }]);

      // Assert
      expect(messages(recorder)).toEqual(['turn 1 | mode ask | system - | prompt one']);
    });

    it('gives a resumed session the changed instructions as its system prompt, with no preamble', async () => {
      // Arrange
      const { session, recorder } = await opened(newRuntime(), fakeHarness(), {
        resumeSessionId: 'fake-session-9',
        instructionsChanged: true,
        instructions: 'You are Rita, now with new rules.',
      });

      // Act
      await session.prompt([{ type: 'text', text: 'one' }]);

      // Assert
      expect(messages(recorder)).toEqual([
        'turn 1 | mode ask | system You are Rita, now with new rules. | prompt one',
      ]);
    });

    it.each([
      ['the agent does not know the session', {}, 'gone'],
      ['the agent cannot resume', { FAKE_ACP_RESUME: '0' }, 'fake-session-9'],
      ['the agent cannot load the session', { FAKE_ACP_LOAD: '1' }, 'gone'],
    ])('starts a new session when %s', async (_, env, resumeSessionId) => {
      const { session } = await opened(newRuntime(), fakeHarness(env), { resumeSessionId });

      expect(session).toEqual(expect.objectContaining({ id: 'fake-session-1', resumed: false }));
    });

    it('changes the mode through a config option when the agent has no session modes', async () => {
      const { session, recorder } = await opened(
        newRuntime(),
        fakeHarness({ FAKE_ACP_MODE_CONFIG: '1' }),
      );

      const [, failure] = await session.setMode('auto');
      await session.prompt([{ type: 'text', text: 'hi' }]);

      expect(failure).toBeUndefined();
      expect(session.controls.modes).toEqual([
        { id: 'ask', name: 'Ask' },
        { id: 'auto', name: 'Auto' },
      ]);
      expect(messages(recorder)).toEqual(['turn 1 | mode auto | system You are Rita. | prompt hi']);
    });

    it('works with an agent that advertises no capabilities', async () => {
      const { session, recorder } = await opened(
        newRuntime(),
        fakeHarness({ FAKE_ACP_BARE: '1' }),
        {
          resumeSessionId: 'fake-session-7',
        },
      );

      await session.prompt([{ type: 'text', text: 'go' }]);
      await session.close();

      expect(session.resumed).toBe(false);
      expect(messages(recorder)).toEqual([
        'turn 1 | mode ask | system - | prompt You are Rita.\n\n---\n\ngo',
      ]);
    });

    it('cancels permission requests for sessions the office does not know', async () => {
      const { session, recorder } = await opened(newRuntime(), fakeHarness());

      await session.prompt([{ type: 'text', text: 'fake: stray' }]);

      expect(messages(recorder)).toEqual(['cancelled']);
    });

    it('gives the session the office’s tools, which its agent calls with the task’s key', async () => {
      // Arrange
      const server = createServer((request, response) => {
        const caller = request.headers.authorization === 'Bearer key-1' ? 'task-1' : 'nobody';
        response.setHeader('content-type', 'application/json');
        response.end(
          JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            result: { content: [{ text: `You are ${caller}.` }] },
          }),
        );
      });
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      const tools = { name: 'cubo', url: `http://127.0.0.1:${port}/mcp`, token: 'key-1' };
      const { session, recorder } = await opened(newRuntime(), fakeHarness(), { tools });

      // Act
      await session.prompt([{ type: 'text', text: 'fake: call who_am_i' }]);
      await new Promise((resolve) => server.close(resolve));

      // Assert
      expect(messages(recorder)).toEqual(['You are task-1.']);
    });

    it('gives the agent the servers it starts itself, such as its test browser', async () => {
      // Arrange
      const servers = [{ name: 'browser', command: 'node', args: ['cli.js'] }];
      const { session, recorder } = await opened(newRuntime(), fakeHarness(), { servers });

      // Act
      await session.prompt([{ type: 'text', text: 'fake: call who_am_i' }]);

      // Assert
      expect(messages(recorder)).toEqual(['no http tools (stdio browser)']);
    });

    it('says whether the agent takes images, and passes them on', async () => {
      // Arrange
      const runtime = newRuntime();
      const { session, recorder } = await opened(runtime, fakeHarness());
      const { session: textOnly } = await opened(
        newRuntime(),
        fakeHarness({ FAKE_ACP_IMAGES: '0' }),
      );

      // Act
      await session.prompt([
        { type: 'text', text: 'look' },
        { type: 'image', mimeType: 'image/png', data: 'aGk=' },
      ]);

      // Assert
      expect({
        accepts: [session.acceptsImages, textOnly.acceptsImages],
        said: messages(recorder).at(-1),
      }).toEqual({ accepts: [true, false], said: expect.stringContaining('prompt look[image]') });
    });

    it('gives an agent that cannot reach HTTP servers the stdio shim instead', async () => {
      // Arrange
      const runtime = newRuntime({ command: process.execPath, args: ['mcp-shim.js'] });
      const tools = { name: 'cubo', url: 'http://127.0.0.1:1/mcp', token: 'key-1' };
      const { session, recorder } = await opened(runtime, fakeHarness({ FAKE_ACP_MCP_HTTP: '0' }), {
        tools,
      });

      // Act
      await session.prompt([{ type: 'text', text: 'fake: call who_am_i' }]);

      // Assert
      expect(messages(recorder)).toEqual(['no http tools (stdio cubo)']);
    });

    it('lists the sessions the harness keeps for a folder, page by page, leaving those of other folders', async () => {
      // Act
      const [listing] = await newRuntime().listSessions(fakeHarness(), '/work/shop');

      // Assert
      expect(listing).toEqual({
        resumable: true,
        sessions: [
          {
            sessionId: 'fake-session-outside-1',
            title: 'Tidy the cart',
            updatedAt: '2026-12-11T09:00:00.000Z',
          },
          { sessionId: 'fake-session-outside-2' },
        ],
      });
    });

    it.each([
      [
        'cannot list sessions',
        { FAKE_ACP_LIST: '0', FAKE_ACP_RESUME: '0' },
        { sessions: [], resumable: false },
      ],
      [
        'fails on a later page',
        { FAKE_ACP_LIST_FAILS: '1', FAKE_ACP_LOAD: '1' },
        {
          sessions: [
            {
              sessionId: 'fake-session-outside-1',
              title: 'Tidy the cart',
              updatedAt: '2026-12-11T09:00:00.000Z',
            },
          ],
          resumable: true,
        },
      ],
    ])('lists what it can when the harness %s', async (_case, env, expected) => {
      // Act
      const [listing] = await newRuntime().listSessions(fakeHarness(env), '/work/shop');

      // Assert
      expect(listing).toEqual(expected);
    });

    it('reports a harness that does not start when listing sessions', async () => {
      // Act
      const [, failure] = await newRuntime().listSessions(
        fakeHarness({ FAKE_ACP_CRASH_ON_START: '1' }),
        '/work',
      );

      // Assert
      expect(failure).toBeInstanceOf(HarnessUnavailableFailure);
    });

    it('passes on the commands an agent offers before the office listens to the session', async () => {
      const runtime = newRuntime();

      const { session, recorder } = await opened(runtime, fakeHarness({ FAKE_ACP_COMMANDS: '1' }));
      await session.prompt([{ type: 'text', text: 'hello' }]);

      expect(recorder.activities.slice(0, 2)).toEqual([
        { type: 'title', title: 'New session' },
        {
          type: 'commands',
          commands: [
            { name: 'compact', description: 'Compact the conversation' },
            { name: 'review', description: 'Review' },
          ],
        },
      ]);
    });

    it('compacts when it is sent the compact command', async () => {
      const runtime = newRuntime();
      const { session, recorder } = await opened(runtime, fakeHarness({ FAKE_ACP_COMMANDS: '1' }));

      const [end] = await session.prompt([{ type: 'text', text: '/compact' }]);

      expect({
        end: end?.stopReason,
        said: messages(recorder),
        last: recorder.activities.at(-1),
      }).toEqual({
        end: 'end_turn',
        said: [],
        last: { type: 'usage', usage: { used: 50_000, size: 1_000_000 } },
      });
    });

    it('probes the commands a harness offers', async () => {
      const [probe] = await newRuntime().probe(fakeHarness({ FAKE_ACP_COMMANDS: '1' }));

      expect(probe?.commands).toEqual([
        { name: 'compact', description: 'Compact the conversation' },
        { name: 'review', description: 'Review' },
      ]);
    });

    it('probes what a harness offers', async () => {
      const [probe] = await newRuntime().probe(fakeHarness());

      expect(probe).toEqual({
        agentName: 'Fake ACP agent',
        agentVersion: '1.0.0',
        models: [
          { id: 'fast', name: 'Fast' },
          { id: 'smart', name: 'Smart' },
        ],
        modes: [
          { id: 'ask', name: 'Ask' },
          { id: 'plan', name: 'Plan' },
          { id: 'auto', name: 'Auto' },
        ],
        authMethods: [
          { id: 'fake-login', name: 'Fake login', description: 'Signs in from a terminal' },
          { id: 'fake-token', name: 'Fake token' },
          { id: 'fake-bare-login', name: 'Bare login' },
        ],
        supportsResume: true,
        needsSignIn: false,
      });
    });

    it('signs in with a terminal login or through the agent', async () => {
      const runtime = newRuntime();

      const [, terminal] = await runtime.authenticate(
        fakeHarness({ FAKE_ACP_AUTH: 'required' }),
        'fake-login',
      );
      const [, agent] = await runtime.authenticate(
        fakeHarness({ FAKE_ACP_AUTH: 'required' }),
        'fake-token',
      );

      expect(terminal).toBeUndefined();
      expect(agent).toBeUndefined();
    });

    it('says who the harness is signed in as, without their address, and whether it can sign out', async () => {
      // Arrange
      const runtime = newRuntime();

      // Act
      const results = await Promise.all([
        runtime.signInStatus(fakeHarness({ FAKE_ACP_ACCOUNTS: '1' })),
        runtime.signInStatus(fakeHarness({ FAKE_ACP_ACCOUNTS: '1', FAKE_ACP_AUTH: 'required' })),
        runtime.signInStatus(fakeHarness({ FAKE_ACP_ACCOUNTS: '1', FAKE_ACP_STATUS_FAILS: '1' })),
        runtime.signInStatus(fakeHarness()),
      ]);

      // Assert
      expect(results.map(([status]) => status)).toEqual([
        {
          state: 'signedIn',
          accounts: [
            { label: 'Fake plan', name: 'Ada', active: true },
            { label: 'Fake key', active: false },
          ],
          canSignOut: true,
        },
        { state: 'signedOut', accounts: [], canSignOut: true },
        { state: 'unknown', accounts: [], canSignOut: true },
        { state: 'unknown', accounts: [], canSignOut: false },
      ]);
    });

    it('signs the harness out when its agent can', async () => {
      // Act
      const [, failure] = await newRuntime().signOut(fakeHarness({ FAKE_ACP_ACCOUNTS: '1' }));

      // Assert
      expect(failure).toBeUndefined();
    });
  });

  describe('a session without tools', () => {
    /** The fake agent under the harness that comes bundled with the office, or under one with its own command. */
    const bundled: Harness = aHarness({ launch: { kind: 'bundled', entry: 'claude-agent-acp' } });
    const launches = mock<LaunchResolver>({
      resolve: () => ({ command: process.execPath, args: [FIXTURE], env: {} }),
    });

    const own = { settingSources: ['user'] };

    it.each<[string, Harness, Pick<SessionRequest, 'toolless' | 'ownSettingsOnly'>, object | null]>(
      [
        [
          'turns off the bundled adapter’s built-in tools, other MCP servers and hooks, and reads no project settings',
          bundled,
          { toolless: true },
          {
            claudeCode: {
              options: {
                ...own,
                tools: [],
                strictMcpConfig: true,
                settings: { disableAllHooks: true },
                persistSession: false,
              },
            },
          },
        ],
        [
          'asks it for the person’s own settings alone, with tools, when only that is asked',
          bundled,
          { ownSettingsOnly: true },
          { claudeCode: { options: own } },
        ],
        ['sends the bundled adapter nothing for any other session', bundled, {}, null],
        [
          'sends another harness nothing, as it knows no such options',
          fakeHarness(),
          { toolless: true, ownSettingsOnly: true },
          null,
        ],
      ],
    )('%s', async (_case, harness, asked, meta) => {
      // Arrange
      const { session, recorder } = await opened(
        newRuntime(undefined, ACPAgentRuntime, launches),
        harness,
        asked,
      );

      // Act
      await session.prompt([{ type: 'text', text: 'fake: session-meta' }]);

      // Assert
      expect(JSON.parse(messages(recorder)[0]!)).toEqual(meta);
    });
  });

  describe('a session without tools on a computer whose managed settings refuse it', () => {
    const bundled = fakeHarness({ FAKE_ACP_MANAGED_MCP: '1' });
    const launches = Object.assign(new LaunchResolver(new NodeRuntime()), {
      resolve: () => ({
        command: process.execPath,
        args: [FIXTURE],
        env: { FAKE_ACP_MANAGED_MCP: '1' },
      }),
    });
    const harness: Harness = { ...bundled, launch: { kind: 'bundled', entry: 'claude-agent-acp' } };

    it('says the managed settings refused it', async () => {
      // Arrange
      const runtime = newRuntime(undefined, ACPAgentRuntime, launches);
      const { sessionRequest } = request(harness);

      // Act
      const [, failure] = await runtime.openSession({ ...sessionRequest, toolless: true });

      // Assert
      expect(failure).toEqual(new ToollessRefusedFailure('harness-1'));
    });

    it('opens a session with tools and the person’s own settings alone there', async () => {
      // Arrange
      const runtime = newRuntime(undefined, ACPAgentRuntime, launches);

      // Act
      const [session] = await runtime.openSession({
        ...request(harness).sessionRequest,
        ownSettingsOnly: true,
      });

      // Assert
      expect(session).toBeDefined();
    });

    it('opens a session with tools there', async () => {
      // Arrange
      const runtime = newRuntime(undefined, ACPAgentRuntime, launches);

      // Act
      const [session] = await runtime.openSession(request(harness).sessionRequest);

      // Assert
      expect(session).toBeDefined();
    });

    it.each([
      ['its managed settings refusal', { FAKE_ACP_MANAGED_MCP: 'always' }, undefined],
      [
        'a settings error whose key is named as the refusal',
        {
          FAKE_ACP_SETTINGS_ERROR:
            'You cannot use --strict-mcp-config when an enterprise MCP config is present',
        },
        true,
      ],
    ])('reports %s as the harness being unavailable', async (_case, env, toolless) => {
      // Arrange
      const answering = Object.assign(new LaunchResolver(new NodeRuntime()), {
        resolve: () => ({ command: process.execPath, args: [FIXTURE], env }),
      });
      const runtime = newRuntime(undefined, ACPAgentRuntime, answering);
      const { sessionRequest } = request(harness);

      // Act
      const [, failure] = await runtime.openSession({
        ...sessionRequest,
        ...(toolless ? { toolless } : {}),
      });

      // Assert
      // A refusal of a session without tools is a kind of unavailability, so the name tells them apart.
      expect(failure?.name).toBe('HarnessUnavailableFailure');
    });

    it('reports any other refusal of a session without tools as the harness being unavailable', async () => {
      // Arrange
      const runtime = newRuntime();
      const { sessionRequest } = request(fakeHarness({ FAKE_ACP_NEW_FAILS: '1' }));

      // Act
      const [, failure] = await runtime.openSession({ ...sessionRequest, toolless: true });

      // Assert
      expect(failure).toEqual(
        new HarnessUnavailableFailure('harness-1', 'Internal error: No sessions today'),
      );
    });
  });

  describe('the folder a check or a terminal sign-in runs in', () => {
    type Logged = {
      readonly event: 'login' | 'session';
      readonly folder: string;
      readonly entries: readonly string[];
      readonly permissions: number;
      readonly meta: unknown;
    };

    let logs: string;

    beforeEach(() => {
      logs = mkdtempSync(join(tmpdir(), 'cubo-acp-logs-'));
    });

    afterEach(() => {
      rmSync(logs, { recursive: true, force: true });
    });

    const scratch = () => join(office, 'scratch');

    const logging = (env: Record<string, string> = {}) =>
      fakeHarness({ FAKE_ACP_FOLDER_LOG: join(logs, 'folders.jsonl'), ...env });

    const logged = (): Logged[] =>
      readFileSync(join(logs, 'folders.jsonl'), 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line));

    /** Windows has no such permissions: there the folder has those of the office's data folder. */
    const onlyThisUser = process.platform === 'win32' ? expect.any(Number) : 0o700;

    const privateFolder = () => ({
      folder: expect.stringContaining(join(scratch(), 'harness-')),
      entries: [],
      permissions: onlyThisUser,
    });

    it('opens a check’s session in a new, empty scratch folder of the office that only this user can read', async () => {
      // Arrange
      const runtime = newRuntime();

      // Act
      await runtime.probe(logging());
      await runtime.probe(logging());

      // Assert
      const [first, second] = logged();
      expect(first).toEqual({
        event: 'session',
        meta: null,
        projectSettings: '1',
        ...privateFolder(),
      });
      expect(second?.folder).not.toBe(first?.folder);
    });

    it.each<[string, Record<string, string>]>([
      ['a check', {}],
      ['a check of a harness that needs a sign-in', { FAKE_ACP_AUTH: 'required' }],
      ['a check whose session fails', { FAKE_ACP_NEW_FAILS: '1' }],
      ['a check whose agent cannot start', { FAKE_ACP_CRASH_ON_START: '1' }],
    ])('removes the folder of %s', async (_case, env) => {
      // Act
      await newRuntime().probe(logging(env));

      // Assert
      expect(readdirSync(scratch())).toEqual([]);
    });

    it('asks the bundled adapter for the person’s own settings alone, keeping no record of the session', async () => {
      // Arrange
      const launches = mock<LaunchResolver>({
        resolve: () => ({
          command: process.execPath,
          args: [FIXTURE],
          env: { FAKE_ACP_FOLDER_LOG: join(logs, 'folders.jsonl') },
        }),
      });
      const harness = aHarness({ launch: { kind: 'bundled', entry: 'claude-agent-acp' } });

      // Act
      await newRuntime(undefined, ACPAgentRuntime, launches).probe(harness);

      // Assert
      expect(logged()[0]?.meta).toEqual({
        claudeCode: { options: { settingSources: ['user'], persistSession: false } },
      });
    });

    it.each<[string, string, Record<string, string>]>([
      ['a terminal sign-in', 'fake-login', {}],
      ['a failed terminal sign-in', 'fake-login', { FAKE_ACP_LOGIN_FAILS: '1' }],
    ])('runs %s in a private folder and removes it', async (_case, method, env) => {
      // Act
      await newRuntime().authenticate(logging(env), method);

      // Assert
      expect(logged()).toEqual([
        { event: 'login', meta: null, projectSettings: '1', ...privateFolder() },
      ]);
      expect(readdirSync(scratch())).toEqual([]);
    });

    it('removes the folder of a terminal sign-in that is given up', async () => {
      // Act
      await newRuntime(undefined, ImpatientRuntime).authenticate(logging(), 'fake-bare-login');

      // Assert
      expect(readdirSync(scratch())).toEqual([]);
    });

    it('fails a check and a terminal sign-in when no private folder can be made', async () => {
      // Arrange
      const runtime = newRuntime();
      writeFileSync(scratch(), 'a file where the scratch folders go');

      // Act
      const [, probe] = await runtime.probe(logging());
      const [, login] = await runtime.authenticate(logging(), 'fake-login');

      // Assert
      const failure = new HarnessUnavailableFailure(
        'harness-1',
        expect.stringContaining('No private folder could be made to run it in: Error: EEXIST'),
      );
      expect([probe, login]).toEqual([failure, failure]);
      expect(existsSync(join(logs, 'folders.jsonl'))).toBe(false);
    });
  });

  describe('a check of an agent that says nobody is signed in, and opens a session all the same', () => {
    const accounts = { FAKE_ACP_ACCOUNTS: '1', FAKE_ACP_COMMANDS: '1' };

    it('says it needs a sign-in', async () => {
      // Act
      const [probe] = await newRuntime().probe(
        fakeHarness({ ...accounts, FAKE_ACP_STATUS: 'unauthenticated' }),
      );

      // Assert
      expect({ needsSignIn: probe?.needsSignIn, models: probe?.models.length }).toEqual({
        needsSignIn: true,
        models: 2,
      });
    });

    it.each([
      ['that is signed in', { ...accounts, FAKE_ACP_STATUS: 'authenticated' }],
      ['that cannot tell', { ...accounts, FAKE_ACP_STATUS: 'unknown' }],
      ['whose status fails', { ...accounts, FAKE_ACP_STATUS_FAILS: '1' }],
      [
        'that does not advertise a status',
        { FAKE_ACP_STATUS: 'unauthenticated', FAKE_ACP_COMMANDS: '1' },
      ],
    ])('does not say so of an agent %s', async (_, env) => {
      // Act
      const [probe] = await newRuntime().probe(fakeHarness(env));

      // Assert
      expect(probe?.needsSignIn).toBe(false);
    });
  });

  describe('a check or a sign-in that has to be ended', () => {
    let pidFile: string;
    /** Whether the agent was still running as each scratch folder was removed. */
    let runningAtRemoval: boolean[];

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      pidFile = join(office, 'agent.pid');
      runningAtRemoval = [];
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    const agent = (env: Record<string, string>) =>
      fakeHarness({ FAKE_ACP_PID_FILE: pidFile, ...env });

    const agentPid = () => Number(readFileSync(pidFile, 'utf8'));

    const started = () => until(() => existsSync(pidFile) && readFileSync(pidFile, 'utf8') !== '');

    function watched(): ACPAgentRuntime {
      const real = officeScratch();
      return newRuntime(undefined, ACPAgentRuntime, undefined, {
        create: (kind) => real.create(kind),
        clear: () => real.clear(),
        remove: (path) => {
          runningAtRemoval.push(isRunning(agentPid()));
          return real.remove(path);
        },
      });
    }

    const folders = () => readdirSync(join(office, 'scratch'));

    const tooLong = new HarnessUnavailableFailure(
      'harness-1',
      expect.stringContaining('did not answer within 3 minutes'),
    );
    const closing = new HarnessUnavailableFailure('harness-1', 'The office is shutting down.');

    it('gives up on an agent that never answers, once the time for a check is up', async () => {
      // Arrange
      const check = watched().probe(agent({ FAKE_ACP_SILENT: '1' }));
      let ended = false;
      void check.then(() => {
        ended = true;
      });
      await started();
      await vi.advanceTimersByTimeAsync(CHECK_TIMEOUT_MS - 1);
      const early = { ended, running: isRunning(agentPid()), folders: folders().length };

      // Act
      await vi.advanceTimersByTimeAsync(1);
      const [, failure] = await check;

      // Assert
      expect({ early, failure, running: isRunning(agentPid()), folders: folders() }).toEqual({
        early: { ended: false, running: true, folders: 1 },
        failure: tooLong,
        running: false,
        folders: [],
      });
    });

    it('gives up on an agent that never opens the session', async () => {
      // Arrange
      const hold = join(office, 'hold');
      const check = watched().probe(agent({ FAKE_ACP_NEW_HOLD_FILE: hold }));
      await until(() => existsSync(`${hold}.asked`));

      // Act
      await vi.advanceTimersByTimeAsync(CHECK_TIMEOUT_MS);
      const [, failure] = await check;

      // Assert
      expect({ failure, running: isRunning(agentPid()), folders: folders() }).toEqual({
        failure: tooLong,
        running: false,
        folders: [],
      });
    });

    it('kills an agent that does not stop when asked, and only then removes its folder', async () => {
      // Arrange
      const ending = vi.spyOn(AgentProcess.prototype, 'end');
      const check = watched().probe(agent({ FAKE_ACP_IGNORE_TERM: '1', FAKE_ACP_COMMANDS: '1' }));
      await until(() => existsSync(join(office, 'scratch')) && existsSync(pidFile));
      let ended = false;
      void check.then(() => {
        ended = true;
      });
      // The check asks the agent to stop as soon as it has its answer, and then waits for it.
      await until(() => ending.mock.calls.length === 1);
      await vi.advanceTimersByTimeAsync(AGENT_EXIT_WAIT_MS - 1);
      const early = { ended, running: isRunning(agentPid()), removals: runningAtRemoval.length };

      // Act
      await vi.advanceTimersByTimeAsync(1);
      const [probe] = await check;

      // Assert
      expect({ early, answered: probe?.agentName, runningAtRemoval }).toEqual({
        early: { ended: false, running: true, removals: 0 },
        answered: 'Fake ACP agent',
        runningAtRemoval: [false],
      });
      ending.mockRestore();
    });

    it('keeps the answer of an agent that gives it just in time and is slow to exit', async () => {
      // Arrange
      const ending = vi.spyOn(AgentProcess.prototype, 'end');
      const hold = join(office, 'hold');
      const check = watched().probe(
        agent({
          FAKE_ACP_IGNORE_TERM: '1',
          FAKE_ACP_COMMANDS: '1',
          FAKE_ACP_NEW_HOLD_FILE: hold,
        }),
      );
      await until(() => existsSync(`${hold}.asked`));
      await vi.advanceTimersByTimeAsync(CHECK_TIMEOUT_MS - 1);
      writeFileSync(hold, '');
      await until(() => ending.mock.calls.length === 1);

      // Act
      await vi.advanceTimersByTimeAsync(AGENT_EXIT_WAIT_MS);
      const [probe, failure] = await check;

      // Assert
      expect({ failure, answered: probe?.agentName }).toEqual({
        failure: undefined,
        answered: 'Fake ACP agent',
      });
      ending.mockRestore();
    });

    it('stops waiting for a sign-in status that never comes, and keeps what else it found', async () => {
      // Arrange
      const asked = join(office, 'status.asked');
      const check = watched().probe(
        agent({
          FAKE_ACP_ACCOUNTS: '1',
          FAKE_ACP_COMMANDS: '1',
          FAKE_ACP_STATUS_SILENT_FILE: asked,
        }),
      );
      let ended = false;
      void check.then(() => {
        ended = true;
      });
      await until(() => existsSync(asked));
      await vi.advanceTimersByTimeAsync(STATUS_TIMEOUT_MS - 1);
      const early = ended;

      // Act
      await vi.advanceTimersByTimeAsync(1);
      const [probe] = await check;

      // Assert
      expect({ early, needsSignIn: probe?.needsSignIn, models: probe?.models.length }).toEqual({
        early: false,
        needsSignIn: false,
        models: 2,
      });
    });

    it('stops a running check when the office shuts down, and starts no other', async () => {
      // Arrange
      const runtime = watched();
      const check = runtime.probe(agent({ FAKE_ACP_SILENT: '1' }));
      await started();
      const pid = agentPid();

      // Act
      await runtime.shutdown();
      const stopped = { running: isRunning(pid), folders: folders() };
      const [, failure] = await check;
      const [, later] = await runtime.probe(agent({}));

      // Assert
      expect({ stopped, failure, later, pid: agentPid() }).toEqual({
        stopped: { running: false, folders: [] },
        failure: closing,
        later: closing,
        pid,
      });
    });

    it('starts no agent for a check the office shut down on before it began', async () => {
      // Arrange
      const starting = vi.spyOn(AgentProcess, 'start');
      const runtime = newRuntime();
      const check = runtime.probe(agent({ FAKE_ACP_SILENT: '1' }));

      // Act
      await runtime.stopChecks();
      const [, failure] = await check;

      // Assert
      expect({ failure, started: starting.mock.calls.length, folders: folders() }).toEqual({
        failure: closing,
        started: 0,
        folders: [],
      });
      starting.mockRestore();
    });

    it('ends a terminal sign-in the office shut down on as it was starting', async () => {
      // Arrange
      const real = officeScratch();
      const runtime: ACPAgentRuntime = newRuntime(undefined, ACPAgentRuntime, undefined, {
        create: (kind) => {
          void runtime.stopChecks();
          return real.create(kind);
        },
        clear: () => real.clear(),
        remove: (path) => real.remove(path),
      });

      // Act
      const [, failure] = await runtime.authenticate(
        fakeHarness({ FAKE_ACP_LOGIN_HANGS: '1' }),
        'fake-login',
      );

      // Assert
      expect({ failure, folders: folders() }).toEqual({
        failure: new HarnessAuthenticationFailure('harness-1', 'The office is shutting down.'),
        folders: [],
      });
    });

    it('stops a running terminal sign-in when the office shuts down', async () => {
      // Arrange
      const log = join(office, 'folders.log');
      const runtime = newRuntime();
      const signIn = runtime.authenticate(
        fakeHarness({ FAKE_ACP_LOGIN_HANGS: '1', FAKE_ACP_FOLDER_LOG: log }),
        'fake-login',
      );
      await until(() => existsSync(log));

      // Act
      await runtime.stopChecks();
      const [, failure] = await signIn;

      // Assert
      expect({ failure, folders: folders() }).toEqual({
        failure: new HarnessAuthenticationFailure('harness-1', 'The office is shutting down.'),
        folders: [],
      });
    });
  });

  describe('what a harness is told to read for a check or a sign-in', () => {
    let log: string;

    beforeEach(() => {
      log = join(office, 'folders.log');
    });

    const told = () =>
      readFileSync(log, 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line).projectSettings ?? 'all');

    /** A harness declared with this command; what runs in its place is the fake agent. */
    function declared(command: string, args: string[] = ['acp'], env: Record<string, string> = {}) {
      const harness = aHarness({
        launch: { kind: 'command', command, args },
        env: { FAKE_ACP_FOLDER_LOG: log, ...env },
      });
      const launches = mock<LaunchResolver>({
        resolve: () => ({ command: process.execPath, args: [FIXTURE], env: harness.env }),
      });
      return { harness, runtime: newRuntime(undefined, ACPAgentRuntime, launches) };
    }

    it.each([
      ['opencode', ['acp']],
      ['/home/ada/.opencode/bin/opencode', ['acp']],
      ['C:\\tools\\opencode.cmd', ['acp']],
      ['npx', ['-y', 'opencode-ai@1.2.10', 'acp']],
      ['sh', ['-c', 'exec opencode acp']],
      ['my-opencode-wrapper', []],
    ])(
      'leaves project settings unread for a check and a sign-in of %s %j',
      async (command, args) => {
        // Arrange
        const { harness, runtime } = declared(command, args);

        // Act
        const [probe] = await runtime.probe(harness);
        await runtime.authenticate(harness, 'fake-login');

        // Assert
        expect({ agent: probe?.agentName, told: told() }).toEqual({
          agent: 'Fake ACP agent',
          told: ['1', '1'],
        });
      },
    );

    it('leaves a task’s session of the same harness reading them', async () => {
      // Arrange
      const { harness, runtime } = declared('opencode');

      // Act
      await opened(runtime, harness);

      // Assert
      expect(told()).toEqual(['all']);
    });

    it.each<[string, string, (runtime: ACPAgentRuntime, harness: Harness) => Promise<unknown>]>([
      [
        'a sign-in through the agent',
        'authenticate',
        (runtime, harness) => runtime.authenticate(harness, 'fake-token'),
      ],
      ['the sign-in status', 'status', (runtime, harness) => runtime.signInStatus(harness)],
      ['a sign-out', 'logout', (runtime, harness) => runtime.signOut(harness)],
    ])('leaves project settings unread for %s', async (_case, event, ask) => {
      // Arrange
      const { harness, runtime } = declared('opencode', ['acp'], { FAKE_ACP_ACCOUNTS: '1' });

      // Act
      await ask(runtime, harness);

      // Assert
      expect(JSON.parse(readFileSync(log, 'utf8'))).toEqual({ event, projectSettings: '1' });
    });

    it('tells a bundled adapter nothing of the kind', async () => {
      // Arrange
      const launches = mock<LaunchResolver>({
        resolve: () => ({
          command: process.execPath,
          args: [FIXTURE],
          env: { FAKE_ACP_FOLDER_LOG: log },
        }),
      });
      const harness = aHarness({ launch: { kind: 'bundled', entry: 'claude-agent-acp' } });

      // Act
      await newRuntime(undefined, ACPAgentRuntime, launches).probe(harness);

      // Assert
      expect(told()).toEqual(['all']);
    });
  });

  describe('error handling', () => {
    it('reports a harness that needs a sign-in', async () => {
      const runtime = newRuntime();
      const { sessionRequest } = request(fakeHarness({ FAKE_ACP_AUTH: 'required' }));

      const [, failure] = await runtime.openSession(sessionRequest);
      const [probe] = await runtime.probe(fakeHarness({ FAKE_ACP_AUTH: 'required' }));

      expect(failure).toEqual(
        new HarnessAuthenticationFailure('harness-1', 'Authentication required'),
      );
      expect(probe).toEqual(expect.objectContaining({ needsSignIn: true, models: [] }));
    });

    it('reports a sign-in a prompt needs, as an agent whose sign-in ran out asks once its session is open', async () => {
      // Arrange
      const { session } = await opened(newRuntime(), fakeHarness({ FAKE_ACP_AUTH: 'expired' }));

      // Act
      const [, failure] = await session.prompt([{ type: 'text', text: 'hello' }]);

      // Assert
      expect(failure).toEqual(
        new HarnessAuthenticationFailure('harness-1', 'Authentication required'),
      );
    });

    it('reports a sign-in to a resumed session that needs one', async () => {
      const { sessionRequest } = request(fakeHarness({ FAKE_ACP_AUTH: 'required' }), {
        resumeSessionId: 'fake-session-1',
      });

      const [, failure] = await newRuntime().openSession(sessionRequest);

      expect(failure).toEqual(
        new HarnessAuthenticationFailure('harness-1', 'Authentication required'),
      );
    });

    it('reports a sign-out the agent cannot do or refuses, and a harness that cannot start', async () => {
      // Arrange
      const runtime = newRuntime();
      const missing = aHarness({
        launch: { kind: 'command', command: 'cubo-no-such-agent', args: [] },
      });

      // Act
      const [, unsupported] = await runtime.signOut(fakeHarness());
      const [, refused] = await runtime.signOut(
        fakeHarness({ FAKE_ACP_ACCOUNTS: '1', FAKE_ACP_LOGOUT_FAILS: '1' }),
      );
      const [, statusGone] = await runtime.signInStatus(missing);
      const [, signOutGone] = await runtime.signOut(missing);

      // Assert
      expect({
        unsupported,
        refused: refused?.message,
        gone: [statusGone?.message, signOutGone?.message],
      }).toEqual({
        unsupported: new HarnessAuthenticationFailure(
          'harness-1',
          'Its agent cannot sign out from the office.',
        ),
        refused: expect.stringContaining('Cannot sign out now'),
        gone: ['spawn cubo-no-such-agent ENOENT', 'spawn cubo-no-such-agent ENOENT'],
      });
    });

    it('reports a refused sign-in through the agent', async () => {
      const [, failure] = await newRuntime().authenticate(fakeHarness(), 'unknown');

      expect(failure).toEqual(
        new HarnessAuthenticationFailure('harness-1', 'Invalid params: Unknown sign-in method'),
      );
    });

    it('tries again for each session when the harness cannot start', async () => {
      const harness = aHarness({
        launch: { kind: 'command', command: 'cubo-no-such-agent', args: [] },
      });
      const runtime = newRuntime();

      const results = await Promise.all([
        runtime.openSession(request(harness).sessionRequest),
        runtime.openSession(request(harness).sessionRequest),
      ]);

      expect(results.map(([, failure]) => failure?.message)).toEqual([
        'spawn cubo-no-such-agent ENOENT',
        'spawn cubo-no-such-agent ENOENT',
      ]);
    });

    it('gives up on a terminal login that never finishes', async () => {
      const runtime = newRuntime(undefined, ImpatientRuntime);

      const [, failure] = await runtime.authenticate(fakeHarness(), 'fake-bare-login');

      expect(failure).toEqual(
        new HarnessAuthenticationFailure('harness-1', 'The sign-in was not finished in time.'),
      );
    });

    it('reports a failed terminal login', async () => {
      const [, failure] = await newRuntime().authenticate(
        fakeHarness({ FAKE_ACP_LOGIN_FAILS: '1' }),
        'fake-login',
      );

      expect(failure).toEqual(
        new HarnessAuthenticationFailure('harness-1', 'The agent stopped (exit code 1).'),
      );
    });

    it('reports a harness whose command does not exist', async () => {
      const harness = aHarness({
        launch: { kind: 'command', command: 'cubo-no-such-agent', args: [] },
      });
      const runtime = newRuntime();

      const [, session] = await runtime.openSession(request(harness).sessionRequest);
      const [, probe] = await runtime.probe(harness);
      const [, auth] = await runtime.authenticate(harness, 'x');

      expect(session).toEqual(
        new HarnessUnavailableFailure('harness-1', 'spawn cubo-no-such-agent ENOENT'),
      );
      expect(probe).toEqual(session);
      expect(auth).toEqual(session);
    });

    it('reports an agent that stops while starting, with what it printed', async () => {
      const [, failure] = await newRuntime().probe(fakeHarness({ FAKE_ACP_CRASH_ON_START: '1' }));

      expect(failure).toEqual(
        new HarnessUnavailableFailure(
          'harness-1',
          'The agent stopped (exit code 3).\nfake agent could not start',
        ),
      );
    });

    it('reports a harness that cannot open a session when probing', async () => {
      const [, failure] = await newRuntime().probe(fakeHarness({ FAKE_ACP_NEW_FAILS: '1' }));

      expect(failure).toEqual(
        new HarnessUnavailableFailure('harness-1', 'Internal error: No sessions today'),
      );
    });

    it('closes a session quietly after its agent process died', async () => {
      const { session } = await opened(newRuntime(), fakeHarness());
      await session.prompt([{ type: 'text', text: 'fake: crash' }]);

      await expect(session.close()).resolves.toBeUndefined();
    });

    it('fails the turn when the agent reports an error', async () => {
      const { session } = await opened(newRuntime(), fakeHarness());

      const [, failure] = await session.prompt([{ type: 'text', text: 'fake: fail' }]);

      expect(failure).toEqual(new AgentTurnFailure('Internal error: The fake agent failed'));
    });

    it('fails the turn when the agent process dies and starts a fresh one next time', async () => {
      const runtime = newRuntime();
      const { session } = await opened(runtime, fakeHarness());

      const [, failure] = await session.prompt([{ type: 'text', text: 'fake: crash' }]);
      const next = await opened(runtime, fakeHarness());

      expect(failure).toEqual(new AgentTurnFailure('The agent stopped (exit code 7).'));
      expect(next.session.id).toBe('fake-session-1');
    });

    it('reports refused mode and model changes', async () => {
      const { session } = await opened(newRuntime(), fakeHarness());

      const [, mode] = await session.setMode('broken');
      const [, model] = await session.setModel('broken');

      expect(mode).toEqual(new AgentRequestFailure('Invalid params: Unknown mode'));
      expect(model).toEqual(new AgentRequestFailure('Invalid params: Unknown model'));
    });

    it('changes the effort of a model that has one, with the levels each model offers', async () => {
      // Arrange
      const { session } = await opened(newRuntime(), fakeHarness({ FAKE_ACP_EFFORT: '1' }));

      // Act
      const [, before] = await session.setEffort('high');
      await session.setModel('smart');
      const offered = session.controls.efforts;
      const [, changed] = await session.setEffort('high');
      const current = session.controls.currentEffortId;
      const [, refused] = await session.setEffort('broken');
      await session.setModel('fast');

      // Assert
      expect({ before, offered, changed, current, refused, after: session.controls }).toEqual({
        before: new AgentRequestFailure('This agent does not let you choose an effort.'),
        offered: [
          { id: 'low', name: 'Low' },
          { id: 'high', name: 'High' },
        ],
        changed: undefined,
        current: 'high',
        refused: new AgentRequestFailure('Invalid params: Unknown model'),
        after: expect.not.objectContaining({ efforts: expect.anything() }),
      });
    });

    it('refuses a model change when the agent offers no models', async () => {
      const { session } = await opened(
        newRuntime(),
        fakeHarness({ FAKE_ACP_LOAD: '1', FAKE_ACP_LOAD_VOID: '1' }),
        {
          resumeSessionId: 'fake-session-3',
        },
      );

      const [, failure] = await session.setModel('smart');

      expect(failure).toEqual(
        new AgentRequestFailure('This agent does not let you choose a model.'),
      );
    });
  });
});
