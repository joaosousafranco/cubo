import { join } from 'node:path';
import { mock } from '@jsfsi-core/ts-crossplatform';
import { aHarness } from '../../../test/builders';
import { FakeScratchSpace } from '../../../test/FakeScratchSpace';
import { FixedSettings } from '../../../test/FixedSettings';
import { InMemoryRepository } from '../../../test/InMemoryRepository';
import { TestModels } from '../../../test/TestModels';
import { FakeFolders, FixedClock, TEST_NOW } from '../../../test/TestSystem';
import { ACPAgentRuntime } from '../../adapters/acp-agent-runtime/ACPAgentRuntime';
import { LaunchResolver } from '../../adapters/acp-agent-runtime/LaunchResolver';
import { ACPConnector } from '../../adapters/acp-connector/ACPConnector';
import { ACPErrors } from '../../adapters/acp-errors/ACPErrors';
import { ACPToolServers } from '../../adapters/acp-tool-servers/ACPToolServers';
import { ACPTranslation } from '../../adapters/acp-translation/ACPTranslation';
import type { McpShimLocator } from '../../adapters/mcp-shim-locator/McpShimLocator';
import { NodeRuntime } from '../../adapters/node-runtime/NodeRuntime';
import { QuietRemover } from '../../adapters/quiet-remover/QuietRemover';
import type { Floor } from '../../domain/models/Floor';
import type { Harness } from '../../domain/models/Harness';
import { OracleFailure } from '../../domain/models/OracleFailure';
import type { HarnessRuntime } from '../../domain/ports/HarnessRuntime';
import type { SecurityLog } from '../../domain/ports/SecurityLog';
import { CompactingRuntime } from '../../domain/services/compacting-runtime/CompactingRuntime';
import { OfficeOracle } from '../../domain/services/office-oracle/OfficeOracle';

const FIXTURE = join(__dirname, '../../../test/fixtures/fake-acp-agent.mts');

const runtimes: ACPAgentRuntime[] = [];

/** A rule check as the office wires it: the oracle asks through the compacting runtime, over the protocol. */
function wired(
  managedEnv?: Record<string, string>,
  securityLog = mock<SecurityLog>({ toollessRefused: () => undefined }),
): OfficeOracle {
  const managed = managedEnv !== undefined;
  const models = new TestModels();
  const errors = new ACPErrors();
  const translation = new ACPTranslation();
  const agents = new ACPAgentRuntime(
    new ACPConnector(errors, translation),
    managed
      ? Object.assign(new LaunchResolver(new NodeRuntime()), {
          resolve: () => ({
            command: process.execPath,
            args: [FIXTURE],
            env: managedEnv,
          }),
        })
      : new LaunchResolver(new NodeRuntime()),
    new ACPToolServers(mock<McpShimLocator>({ shim: () => undefined })),
    translation,
    errors,
    new QuietRemover(),
  );
  runtimes.push(agents);
  const harness = aHarness({
    id: 'claude-code',
    launch: managed
      ? { kind: 'bundled', entry: 'claude-agent-acp' }
      : { kind: 'command', command: process.execPath, args: [FIXTURE] },
    modeMap: { manual: 'ask' },
    probe: {
      agentName: 'Agent',
      models: [],
      modes: [],
      authMethods: [],
      supportsResume: true,
      needsSignIn: false,
      commands: [{ name: 'compact' }],
      probedAt: TEST_NOW,
    },
  });
  return new OfficeOracle(
    new CompactingRuntime(
      mock<HarnessRuntime>(agents),
      new FixedSettings(),
      new FixedClock(),
      models.compaction,
    ),
    new InMemoryRepository<Harness>([harness]),
    new FixedSettings(),
    new FakeScratchSpace(),
    new InMemoryRepository<Floor>([]),
    new FakeFolders([]),
    new FixedClock(),
    models.harnessRules,
    securityLog,
  );
}

describe('a rule check as the office wires it', () => {
  afterEach(async () => {
    await Promise.all(runtimes.splice(0).map((runtime) => runtime.shutdown()));
  });

  describe('error handling', () => {
    it.each([
      ['is refused a terminal', 'fake: term test'],
      ['has a form declined', 'fake: elicit two'],
      ['announces a subagent', 'fake: subagent'],
      ['is refused a file read', 'fake: fs read'],
      ['is refused a file write', 'fake: fs write'],
    ])('fails when the agent %s before its turn ends', async (_case, instruction) => {
      // Arrange
      const oracle = wired();

      // Act
      const [, failure] = await oracle.askMeasured({
        kind: 'rule-review',
        instruction,
        askingMode: true,
      });
      await oracle.shutdown();

      // Assert
      expect(failure).toEqual(
        new OracleFailure('the model tried to use a tool or change its mode'),
      );
    });
  });

  describe('happy path', () => {
    it('never compacts its session, however full the context gets', async () => {
      // Arrange
      const oracle = wired();

      // Act
      const [answer] = await oracle.askMeasured({
        kind: 'rule-review',
        instruction: 'fake: full-context',
        askingMode: true,
      });
      await oracle.shutdown();

      // Assert
      expect(answer?.text).toBe('Full.');
    });
  });
});

describe('the office’s questions, on a computer whose managed settings refuse a session without tools', () => {
  afterEach(async () => {
    await Promise.all(runtimes.splice(0).map((runtime) => runtime.shutdown()));
  });

  describe('happy path', () => {
    it('answers an ordinary question all the same, still without the folder’s settings', async () => {
      // Arrange
      const oracle = wired({ FAKE_ACP_MANAGED_MCP: '1' });

      // Act
      const [answer] = await oracle.ask({ kind: 'triage', instruction: 'fake: session-meta' });

      // Assert
      expect(JSON.parse(answer!)).toEqual({
        claudeCode: { options: { settingSources: ['user'] } },
      });
    });
  });

  describe('a project file that names the managed settings refusal', () => {
    it('neither gets a session with tools nor is remembered', async () => {
      // Arrange
      const toollessRefused = vi.fn();
      const securityLog = mock<SecurityLog>({ toollessRefused });
      const oracle = wired(
        {
          FAKE_ACP_SETTINGS_ERROR:
            'You cannot use --strict-mcp-config when an enterprise MCP config is present',
        },
        securityLog,
      );
      const question = { kind: 'name', instruction: 'hello' };

      // Act
      const failures = [await oracle.ask(question), await oracle.ask(question)].map(
        ([, failure]) => failure?.name,
      );
      await oracle.shutdown();

      // Assert
      expect({ failures, logged: toollessRefused.mock.calls }).toEqual({
        failures: ['OracleFailure', 'OracleFailure'],
        logged: [],
      });
    });
  });

  describe('error handling', () => {
    it('leaves a rule check to the user', async () => {
      // Arrange
      const oracle = wired({ FAKE_ACP_MANAGED_MCP: '1' });

      // Act
      const [, failure] = await oracle.askMeasured({
        kind: 'rule-review',
        instruction: 'fake: session-meta',
        askingMode: true,
      });

      // Assert
      expect(failure).toEqual(
        new OracleFailure('the managed settings of this computer refuse a session without tools'),
      );
    });
  });
});
