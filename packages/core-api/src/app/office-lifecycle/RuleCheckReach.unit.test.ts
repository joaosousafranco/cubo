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
import type { Floor } from '../../domain/models/Floor';
import type { Harness } from '../../domain/models/Harness';
import { OracleFailure } from '../../domain/models/OracleFailure';
import type { HarnessRuntime } from '../../domain/ports/HarnessRuntime';
import { CompactingRuntime } from '../../domain/services/compacting-runtime/CompactingRuntime';
import { OfficeOracle } from '../../domain/services/office-oracle/OfficeOracle';

const FIXTURE = join(__dirname, '../../../test/fixtures/fake-acp-agent.mts');

const runtimes: ACPAgentRuntime[] = [];

/** A rule check as the office wires it: the oracle asks through the compacting runtime, over the protocol. */
function wired(): OfficeOracle {
  const models = new TestModels();
  const errors = new ACPErrors();
  const translation = new ACPTranslation();
  const agents = new ACPAgentRuntime(
    new ACPConnector(errors, translation),
    new LaunchResolver(new NodeRuntime()),
    new ACPToolServers(mock<McpShimLocator>({ shim: () => undefined })),
    translation,
    errors,
  );
  runtimes.push(agents);
  const harness = aHarness({
    id: 'claude-code',
    launch: { kind: 'command', command: process.execPath, args: [FIXTURE] },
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
