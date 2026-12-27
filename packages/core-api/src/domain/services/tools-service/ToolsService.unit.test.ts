import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import { anAgentType } from '../../../../test/builders';
import { FixedClock, RecordingEvents, TEST_NOW } from '../../../../test/TestSystem';
import type { AgentTypesRepository } from '../../../repositories/agent-types-repository/AgentTypesRepository';
import { StorageFailure } from '../../models/StorageFailure';
import type { CatalogueTool } from '../../models/ToolCatalogue';
import { ToolCatalogue } from '../../models/ToolCatalogue';
import type { ToolFinder, ToolPresence } from '../../ports/ToolFinder';
import type { ToolVersions } from '../../ports/ToolVersions';
import { ToolsService } from './ToolsService';

type Options = {
  readonly platform?: NodeJS.Platform;
  /** What the finder says of each command; a command it is not told about is missing. */
  readonly presence?: Record<string, ToolPresence>;
  /** What each command says its version is. */
  readonly versions?: Record<string, string>;
  readonly finderThrows?: boolean;
  readonly publishThrows?: boolean;
  readonly mayRun?: boolean;
  readonly refreshThrows?: boolean;
};

function setup(options: Options = {}) {
  const platform = options.platform ?? 'linux';
  const asked: string[][] = [];
  const probed: string[] = [];
  const refreshed: number[] = [];
  const finder = mock<ToolFinder>({
    platform,
    refresh: async () => {
      refreshed.push(asked.length);
      if (options.refreshThrows) throw new Error('boom');
    },
    find: async (commands: readonly string[]) => {
      if (options.finderThrows) throw new Error('boom');
      asked.push([...commands]);
      return new Map(
        commands.map((command) => [command, options.presence?.[command] ?? 'missing']),
      );
    },
  });
  const toolVersions = mock<ToolVersions>({
    version: async (_tool: CatalogueTool, command: string) => {
      probed.push(command);
      return options.versions?.[command];
    },
  });
  const agentTypes = mock<AgentTypesRepository>({
    get: async (id: string) =>
      id === 'gone'
        ? Fail(new StorageFailure('gone'))
        : Ok(anAgentType({ id, mayRun: options.mayRun })),
  });
  const events = new RecordingEvents();
  if (options.publishThrows) {
    events.publish = () => {
      throw new Error('a listener failed');
    };
  }
  const clock = new FixedClock();
  const service = new ToolsService(
    new ToolCatalogue(),
    finder,
    toolVersions,
    agentTypes,
    clock,
    events,
  );
  return { service, asked, probed, events, clock, refreshed };
}

describe('ToolsService', () => {
  describe('check', () => {
    it('finds node and jq installed and pandoc missing from what the finder says, in the catalogue’s order', async () => {
      // Arrange
      const { service } = setup({
        presence: { node: 'found', jq: 'found' },
        versions: { node: '22.1.0', jq: '1.7.1' },
      });

      // Act
      await service.check();

      // Assert
      const { tools } = service.snapshot();
      expect(tools.slice(0, 7)).toEqual([
        { name: 'node', state: 'installed', version: '22.1.0' },
        { name: 'npm', state: 'missing' },
        { name: 'python', state: 'missing' },
        { name: 'git', state: 'missing' },
        { name: 'gh', state: 'missing' },
        { name: 'jq', state: 'installed', version: '1.7.1' },
        { name: 'yq', state: 'missing' },
      ]);
      expect(tools.map((tool) => tool.name)).toEqual(
        new ToolCatalogue().all().map((tool) => tool.name),
      );
    });

    it('asks the finder once for every command of the system, and reads a version only for the command it found', async () => {
      // Arrange
      const { service, asked, probed } = setup({
        platform: 'win32',
        presence: { py: 'found', python: 'found' },
        versions: { py: '3.13.5' },
      });

      // Act
      await service.check();

      // Assert
      expect(asked).toHaveLength(1);
      expect(asked[0]).toContain('py');
      expect(asked[0]).toContain('powershell');
      expect(probed).toEqual(['py']);
      expect(service.snapshot().tools.find((tool) => tool.name === 'python')).toEqual({
        name: 'python',
        state: 'installed',
        version: '3.13.5',
      });
    });

    it('takes the best command when several are found', async () => {
      // Arrange
      const { service, probed } = setup({
        presence: { python3: 'found', python: 'found' },
        versions: { python3: '3.12.3', python: '2.7.18' },
      });

      // Act
      await service.check();

      // Assert
      expect(probed).toEqual(['python3']);
    });

    it('shows a tool installed without a version when it said none', async () => {
      // Arrange
      const { service } = setup({ presence: { awk: 'found' } });

      // Act
      await service.check();

      // Assert
      expect(service.snapshot().tools.find((tool) => tool.name === 'awk')).toEqual({
        name: 'awk',
        state: 'installed',
      });
    });

    it('says a tool could not be checked when a place that could hold it could not be read, and keeps the rest of the list', async () => {
      // Arrange
      const { service } = setup({ presence: { jq: 'unreadable', node: 'found' } });

      // Act
      await service.check();

      // Assert
      const { tools } = service.snapshot();
      expect(tools.find((tool) => tool.name === 'jq')?.state).toBe('unreadable');
      expect(tools.find((tool) => tool.name === 'node')?.state).toBe('installed');
    });

    it('does not throw and calls every tool unreadable when the finder itself fails, so the office still starts', async () => {
      // Arrange
      const { service } = setup({ finderThrows: true });

      // Act
      await service.check();

      // Assert
      const { tools, checkedAt } = service.snapshot();
      expect(tools.every((tool) => tool.state === 'unreadable')).toBe(true);
      expect(checkedAt).toBe(TEST_NOW);
    });

    it('never rejects, even when telling the windows throws, so the start has no unhandled rejection to die of', async () => {
      // Arrange
      const { service } = setup({ publishThrows: true });

      // Act
      const done = service.check();

      // Assert
      await expect(done).resolves.toBeUndefined();
      expect(service.snapshot().checkedAt).toBe(TEST_NOW);
      await expect(service.check()).resolves.toBeUndefined();
    });

    it('stamps the check, and tells the windows the office changed', async () => {
      // Arrange
      const { service, events } = setup();

      // Act
      await service.check();

      // Assert
      expect(service.snapshot().checkedAt).toBe(TEST_NOW);
      expect(events.events).toEqual([{ type: 'office.changed' }]);
    });

    it('lets a second request join the check that is running instead of starting another', async () => {
      // Arrange
      const { service, asked } = setup();

      // Act
      await Promise.all([service.check(), service.check()]);
      await service.check();

      // Assert
      expect(asked).toHaveLength(2);
    });

    it('sees a tool installed after the first check on the next one', async () => {
      // Arrange
      const presence: Record<string, ToolPresence> = {};
      const { service } = setup({ presence });
      await service.check();
      presence.pandoc = 'found';

      // Act
      await service.check();

      // Assert
      expect(service.snapshot().tools.find((tool) => tool.name === 'pandoc')?.state).toBe(
        'installed',
      );
    });
  });

  describe('checkAfterInstall', () => {
    it('reads again where commands are, after any running check, and looks again', async () => {
      // Arrange
      const presence: Record<string, ToolPresence> = {};
      const { service, asked, refreshed } = setup({ presence });
      const running = service.check();

      // Act
      presence.pandoc = 'found';
      await service.checkAfterInstall();
      await running;

      // Assert
      expect([asked.length, refreshed]).toEqual([2, [1]]);
      expect(service.snapshot().tools.find((tool) => tool.name === 'pandoc')?.state).toBe(
        'installed',
      );
    });

    it('still looks when where commands are cannot be read again', async () => {
      // Arrange
      const { service, asked } = setup({ refreshThrows: true });

      // Act
      await service.checkAfterInstall();

      // Assert
      expect(asked).toHaveLength(1);
    });
  });

  describe('snapshot', () => {
    it('has no tools and no check time before the first check', () => {
      // Arrange
      const { service } = setup();

      // Act
      const snapshot = service.snapshot();

      // Assert
      expect(snapshot).toEqual({ tools: [] });
    });
  });

  describe('open', () => {
    it('lists what is installed with its version, and what is missing, with no path in it', async () => {
      // Arrange
      const { service } = setup({
        presence: { node: 'found', jq: 'found', git: 'found', awk: 'found' },
        versions: { node: '22.1.0', git: '2.47.3' },
      });
      await service.check();

      // Act
      const block = await service.open({ agentTypeId: 'software-engineer' });

      // Assert
      expect(block).toBe(
        [
          '[Tools for scripts: use what is installed; do not install anything without asking]',
          'Installed: node 22.1.0, git 2.47.3, jq, awk',
          'Missing: npm, python, gh, yq, sqlite3, pandoc, ffmpeg, magick, rg, curl, pwsh, sed, csvkit, duckdb',
          '',
          '',
        ].join('\n'),
      );
    });

    it('names no tool as missing or as installed when there is none of that kind', async () => {
      // Arrange
      const all = Object.fromEntries(
        new ToolCatalogue()
          .all()
          .flatMap((tool) => new ToolCatalogue().commandsOf(tool, 'linux'))
          .map((command) => [command, 'found' as const]),
      );
      const { service } = setup({ presence: all });
      await service.check();
      const none = setup();
      await none.service.check();

      // Act
      const everything = await service.open({ agentTypeId: 'software-engineer' });
      const nothing = await none.service.open({ agentTypeId: 'software-engineer' });

      // Assert
      expect(everything).not.toContain('Missing');
      expect(nothing).not.toContain('Installed');
    });

    it('lists a tool that could not be checked on its own line, neither installed nor missing', async () => {
      // Arrange
      const { service } = setup({ presence: { jq: 'unreadable' } });
      await service.check();

      // Act
      const block = await service.open({ agentTypeId: 'software-engineer' });

      // Assert
      expect(block).toContain('Not checked: jq\n');
      expect(block).not.toMatch(/Missing:.*\bjq\b/);
    });

    it('gives nothing before the first check has ended', async () => {
      // Arrange
      const { service } = setup({ presence: { node: 'found' } });

      // Act
      const block = await service.open({ agentTypeId: 'software-engineer' });

      // Assert
      expect(block).toBe('');
    });

    it('gives nothing to a type that may not run commands', async () => {
      // Arrange
      const { service } = setup({ presence: { node: 'found' }, mayRun: false });
      await service.check();

      // Act
      const block = await service.open({ agentTypeId: 'writer' });

      // Assert
      expect(block).toBe('');
    });

    it('still lists the tools for a task whose type cannot be read', async () => {
      // Arrange
      const { service } = setup({ presence: { node: 'found' } });
      await service.check();

      // Act
      const block = await service.open({ agentTypeId: 'gone' });

      // Assert
      expect(block).toContain('Installed: node');
    });

    it('is at most 40 lines, whatever the catalogue holds, and holds no variable, user name or path', async () => {
      // Arrange
      const { service } = setup({
        presence: { node: 'found', jq: 'found' },
        versions: { node: '22.1.0' },
      });
      await service.check();

      // Act
      const block = await service.open({ agentTypeId: 'software-engineer' });

      // Assert
      expect(block.split('\n').length).toBeLessThanOrEqual(40);
      expect(block).not.toMatch(/[\\/]|joaofranco|HOME|PATH/);
    });
  });
});
