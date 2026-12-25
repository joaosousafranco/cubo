import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import { aFloor, aTask } from '../../../../test/builders';
import { FakeKeptScriptFiles } from '../../../../test/FakeKeptScriptFiles';
import { InMemoryRepository } from '../../../../test/InMemoryRepository';
import { TestModels } from '../../../../test/TestModels';
import { FixedClock, RecordingEvents, SequentialIds, TEST_NOW } from '../../../../test/TestSystem';
import { FileNotFoundFailure } from '../../models/FileNotFoundFailure';
import type { FileContent } from '../../models/Files';
import type { Floor } from '../../models/Floor';
import { InvalidKeptScriptFailure } from '../../models/InvalidKeptScriptFailure';
import type { KeptScript } from '../../models/KeptScript';
import { KeptScriptNotFoundFailure } from '../../models/KeptScriptNotFoundFailure';
import { StorageFailure } from '../../models/StorageFailure';
import type { Task } from '../../models/Task';
import { TaskNotFoundFailure } from '../../models/TaskNotFoundFailure';
import type { WorkspaceFiles } from '../../ports/WorkspaceFiles';
import type { TaskJournal } from '../task-journal/TaskJournal';
import type { TaskTerminalAccess, TerminalSeat } from '../task-terminal-access/TaskTerminalAccess';
import { KeptScriptsService } from './KeptScriptsService';

const models = new TestModels();
const LATER = '2026-12-12T10:00:00.000Z';

const PROPOSAL = {
  path: '.cubo/scripts/db-report.mjs',
  name: 'db-report',
  description: 'Counts the orders per day.',
  usage: 'node {path} data.db',
};

function aScript(overrides: Partial<KeptScript> = {}): KeptScript {
  return {
    id: 'old-1',
    floorId: 'floor-1',
    scope: 'floor',
    name: 'db-report',
    file: 'db-report.mjs',
    description: 'Counts the orders.',
    usage: 'node {path}',
    source: { kind: 'you' },
    kept: true,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    ...overrides,
  };
}

type Options = {
  readonly scripts?: KeptScript[];
  readonly files?: Record<string, string>;
  readonly content?: FileContent;
  readonly readFails?: boolean;
  /** Where each staged path really is on disk, when a link leads elsewhere. */
  readonly resolves?: Record<string, string>;
  readonly seat?: TerminalSeat | undefined;
  readonly tasks?: Task[];
};

async function office(options: Options = {}) {
  const repository = new InMemoryRepository<KeptScript>(options.scripts ?? []);
  const files = new FakeKeptScriptFiles();
  // Every kept script's file is there unless the test gives the files.
  const given =
    options.files ??
    Object.fromEntries(
      (options.scripts ?? [])
        .filter((script) => script.kept)
        .map((script) => [files.pathOf(models.keptScripts.placeOf(script), script.file), 'x']),
    );
  for (const [path, text] of Object.entries(given)) files.files.set(path, text);
  const removed: string[] = [];
  const resolves = { ...options.resolves };
  const reads: string[] = [];
  const workspace = mock<WorkspaceFiles>({
    resolve: async (_root: string, path: string) => Ok(resolves[path] ?? path),
    read: async (_root: string, path: string) => {
      reads.push(path);
      return options.readFails
        ? Fail(new FileNotFoundFailure('.cubo/scripts/db-report.mjs'))
        : Ok(options.content ?? { kind: 'text', text: 'console.log(1);', size: 15 });
    },
    remove: async (root: string, path: string) => {
      removed.push(`${root}:${path}`);
      return Fail(new FileNotFoundFailure(path));
    },
  });
  const seats: { current: TerminalSeat | undefined } = {
    current:
      'seat' in options ? options.seat : { floorId: 'floor-1', name: 'Rita', cwd: '/work/task-1' },
  };
  const access = mock<TaskTerminalAccess>({ seat: async () => seats.current });
  const tasks = options.tasks ?? [aTask({ status: 'idle' })];
  const journal = mock<TaskJournal>({ get: (id: string) => tasks.find((task) => task.id === id) });
  const floors = new InMemoryRepository<Floor>([
    aFloor(),
    aFloor({ id: 'floor-2', name: 'Billing', path: '/work/other' }),
  ]);
  const events = new RecordingEvents();
  const clock = new FixedClock();
  const service = new KeptScriptsService(
    repository,
    files,
    workspace,
    access,
    journal,
    floors,
    new SequentialIds(),
    events,
    clock,
    models.keptScripts,
  );
  await service.load();
  return { service, repository, files, removed, events, clock, floors, seats, resolves, reads };
}

describe('KeptScriptsService', () => {
  describe('happy path', () => {
    it('takes a proposal with the staged file’s text, from the task, on its floor', async () => {
      // Arrange
      const built = await office();

      // Act
      const [script] = await built.service.propose('task-1', PROPOSAL, 'Rita');

      // Assert
      expect({ script, events: built.events.events.length }).toEqual({
        script: {
          id: 'script-1',
          floorId: 'floor-1',
          scope: 'floor',
          name: 'db-report',
          file: 'db-report.mjs',
          description: 'Counts the orders per day.',
          usage: 'node {path} data.db',
          source: { kind: 'task', taskId: 'task-1', title: 'Fix the bug', name: 'Rita' },
          kept: false,
          text: 'console.log(1);',
          stagedPath: '.cubo/scripts/db-report.mjs',
          taskId: 'task-1',
          createdAt: TEST_NOW,
          updatedAt: TEST_NOW,
        },
        events: 1,
      });
    });

    it('takes what a proposal saves and the tools it uses, and leaves them out when it gives none', async () => {
      // Arrange
      const built = await office();

      // Act
      const [full] = await built.service.propose('task-1', {
        ...PROPOSAL,
        saves: 'Runs in a second.',
        uses: ['node'],
      });
      const [plain] = await built.service.propose('task-1', { ...PROPOSAL, name: 'other' });

      // Assert
      expect({
        full: { saves: full?.saves, uses: full?.uses },
        plain: 'saves' in plain! || 'uses' in plain!,
      }).toEqual({ full: { saves: 'Runs in a second.', uses: ['node'] }, plain: false });
    });

    it('keeps a proposal’s saves and uses, and a new version replaces the old script’s', async () => {
      // Arrange
      const built = await office({
        scripts: [aScript({ saves: 'Old words.', uses: ['python3'] })],
        files: { '/data/floors/floor-1/scripts/db-report.mjs': 'x' },
      });
      await built.service.propose('task-1', { ...PROPOSAL, saves: 'New words.', uses: ['node'] });
      await built.service.propose('task-1', { ...PROPOSAL, name: 'fresh', uses: ['jq'] });

      // Act
      const [version] = await built.service.keep('script-1');
      const [fresh] = await built.service.keep('script-2');

      // Assert
      expect({
        version: { saves: version?.saves, uses: version?.uses },
        fresh: { saves: fresh?.saves, uses: fresh?.uses },
      }).toEqual({
        version: { saves: 'New words.', uses: ['node'] },
        fresh: { saves: undefined, uses: ['jq'] },
      });
    });

    it('drops the old script’s saves and uses when its new version gives none', async () => {
      // Arrange
      const built = await office({
        scripts: [aScript({ saves: 'Old words.', uses: ['python3'] })],
        files: { '/data/floors/floor-1/scripts/db-report.mjs': 'x' },
      });
      await built.service.propose('task-1', PROPOSAL);

      // Act
      const [version] = await built.service.keep('script-1');

      // Assert
      expect('saves' in version! || 'uses' in version!).toBe(false);
    });

    it('keeps a proposal: writes its file, drops what only a proposal carries and tidies the staged file', async () => {
      // Arrange
      const built = await office();
      await built.service.propose('task-1', PROPOSAL);

      // Act
      const [kept] = await built.service.keep('script-1');

      // Assert
      expect({
        kept,
        file: built.files.files.get('/data/floors/floor-1/scripts/db-report.mjs'),
        removed: built.removed,
        path: built.service.pathOf(kept!),
        block: await built.service.open({ floorId: 'floor-1' }),
      }).toEqual({
        kept: {
          id: 'script-1',
          floorId: 'floor-1',
          scope: 'floor',
          name: 'db-report',
          file: 'db-report.mjs',
          description: 'Counts the orders per day.',
          usage: 'node {path} data.db',
          source: { kind: 'task', taskId: 'task-1', title: 'Fix the bug' },
          kept: true,
          createdAt: TEST_NOW,
          updatedAt: TEST_NOW,
        },
        file: 'console.log(1);',
        removed: ['/work/task-1:.cubo/scripts/db-report.mjs'],
        path: '/data/floors/floor-1/scripts/db-report.mjs',
        block:
          '[Kept scripts: run one of these instead of redoing its work]\n' +
          '- db-report: Counts the orders per day. Run: node /data/floors/floor-1/scripts/db-report.mjs data.db\n\n',
      });
    });

    it('keeps a new version in the old script’s place, under its id, with the new text', async () => {
      // Arrange
      const built = await office({
        scripts: [aScript({ scope: 'global', floorId: 'floor-2', file: 'db-report.py' })],
        files: { '/data/global/scripts/db-report.py': 'print(1)' },
      });
      const [proposal] = await built.service.propose('task-1', PROPOSAL);
      built.clock.set(LATER);

      // Act
      const [kept] = await built.service.keep('script-1');

      // Assert
      expect({
        replaces: proposal!.replaces,
        kept,
        files: [...built.files.files.entries()],
        ids: built.service.list().map((script) => script.id),
      }).toEqual({
        replaces: 'old-1',
        kept: aScript({
          scope: 'global',
          floorId: 'floor-2',
          description: 'Counts the orders per day.',
          usage: 'node {path} data.db',
          updatedAt: LATER,
        }),
        files: [['/data/global/scripts/db-report.mjs', 'console.log(1);']],
        ids: ['old-1'],
      });
    });

    it('keeps a new version with the same file name by overwriting it', async () => {
      // Arrange
      const built = await office({
        scripts: [aScript()],
        files: { '/data/floors/floor-1/scripts/db-report.mjs': 'old' },
      });
      await built.service.propose('task-1', PROPOSAL);

      // Act
      await built.service.keep('script-1');

      // Assert
      expect([...built.files.files.entries()]).toEqual([
        ['/data/floors/floor-1/scripts/db-report.mjs', 'console.log(1);'],
      ]);
    });

    it('answers a kept script as it is when it is kept again', async () => {
      // Arrange
      const built = await office({ scripts: [aScript()] });

      // Act
      const [kept] = await built.service.keep('old-1');

      // Assert
      expect(kept).toEqual(aScript());
    });

    it('drops a proposal and tidies its staged file', async () => {
      // Arrange
      const built = await office();
      await built.service.propose('task-1', PROPOSAL);

      // Act
      const [, failure] = await built.service.drop('script-1');

      // Assert
      expect({
        failure,
        scripts: built.service.list(),
        removed: built.removed,
      }).toEqual({
        failure: undefined,
        scripts: [],
        removed: ['/work/task-1:.cubo/scripts/db-report.mjs'],
      });
    });

    it('leaves the staged file when the task has no seat any more', async () => {
      // Arrange
      const built = await office();
      await built.service.propose('task-1', PROPOSAL);
      built.seats.current = undefined;

      // Act
      await built.service.drop('script-1');

      // Assert
      expect(built.removed).toEqual([]);
    });

    it('renames a kept script and moves its file', async () => {
      // Arrange
      const built = await office({
        scripts: [aScript()],
        files: { '/data/floors/floor-1/scripts/db-report.mjs': 'x' },
      });
      built.clock.set(LATER);

      // Act
      const [updated] = await built.service.update('old-1', {
        name: 'orders-report',
        description: ' Counts orders. ',
        usage: 'node {path}',
      });

      // Assert
      expect({ updated, files: [...built.files.files.keys()] }).toEqual({
        updated: aScript({
          name: 'orders-report',
          file: 'orders-report.mjs',
          description: 'Counts orders.',
          updatedAt: LATER,
        }),
        files: ['/data/floors/floor-1/scripts/orders-report.mjs'],
      });
    });

    it('changes what a kept script does without moving its file when the name stays', async () => {
      // Arrange
      const built = await office({
        scripts: [aScript()],
        files: { '/data/floors/floor-1/scripts/db-report.mjs': 'x' },
      });

      // Act
      const [updated] = await built.service.update('old-1', {
        name: 'db-report',
        description: 'Counts.',
        usage: 'node {path} --all',
      });

      // Assert
      expect(updated).toEqual(
        aScript({ description: 'Counts.', usage: 'node {path} --all', updatedAt: TEST_NOW }),
      );
    });

    it('renames a proposal and finds the kept script it now replaces', async () => {
      // Arrange
      const built = await office({ scripts: [aScript({ name: 'orders', file: 'orders.mjs' })] });
      await built.service.propose('task-1', PROPOSAL);

      // Act
      const [updated] = await built.service.update('script-1', {
        name: 'orders',
        description: 'Counts.',
        usage: 'node {path}',
      });

      // Assert
      expect({ file: updated!.file, replaces: updated!.replaces }).toEqual({
        file: 'orders.mjs',
        replaces: 'old-1',
      });
    });

    it('moves a kept script to every floor and back', async () => {
      // Arrange
      const built = await office({
        scripts: [aScript()],
        files: { '/data/floors/floor-1/scripts/db-report.mjs': 'x' },
      });

      // Act
      const [global] = await built.service.setScope('old-1', 'global');
      const onGlobal = [...built.files.files.keys()];
      const [floor] = await built.service.setScope('old-1', 'floor');

      // Assert
      expect({
        global: global!.scope,
        onGlobal,
        floor: floor!.scope,
        onFloor: [...built.files.files.keys()],
        f2: await built.service.open({ floorId: 'floor-2' }),
      }).toEqual({
        global: 'global',
        onGlobal: ['/data/global/scripts/db-report.mjs'],
        floor: 'floor',
        onFloor: ['/data/floors/floor-1/scripts/db-report.mjs'],
        f2: '',
      });
    });

    it('answers a script as it is when its scope does not change', async () => {
      // Arrange
      const built = await office({ scripts: [aScript()] });

      // Act
      const [script] = await built.service.setScope('old-1', 'floor');

      // Assert
      expect(script).toEqual(aScript());
    });

    it('sets a proposal’s scope without touching any file', async () => {
      // Arrange
      const built = await office();
      await built.service.propose('task-1', PROPOSAL);

      // Act
      const [script] = await built.service.setScope('script-1', 'global');

      // Assert
      expect({ scope: script!.scope, files: built.files.files.size }).toEqual({
        scope: 'global',
        files: 0,
      });
    });

    it('removes a kept script’s file, then its record', async () => {
      // Arrange
      const built = await office({
        scripts: [aScript()],
        files: { '/data/floors/floor-1/scripts/db-report.mjs': 'x' },
      });

      // Act
      const [, failure] = await built.service.remove('old-1');

      // Assert
      expect({
        failure,
        files: built.files.files.size,
        records: built.repository.all(),
      }).toEqual({ failure: undefined, files: 0, records: [] });
    });

    it('removes a proposal as it drops it', async () => {
      // Arrange
      const built = await office();
      await built.service.propose('task-1', PROPOSAL);

      // Act
      await built.service.remove('script-1');

      // Assert
      expect(built.repository.all()).toEqual([]);
    });

    it('reads a proposal’s stored text and a kept script’s file', async () => {
      // Arrange
      const built = await office({
        scripts: [aScript()],
        files: { '/data/floors/floor-1/scripts/db-report.mjs': 'kept text' },
      });
      await built.service.propose('task-1', { ...PROPOSAL, name: 'other' });

      // Act
      const proposal = await built.service.text('script-1');
      const kept = await built.service.text('old-1');

      // Assert
      expect({ proposal: proposal[0], kept: kept[0] }).toEqual({
        proposal: 'console.log(1);',
        kept: 'kept text',
      });
    });

    it('forgets a floor’s scripts and proposals, keeps the global ones and leaves the files to the floor’s folder', async () => {
      // Arrange
      const built = await office({
        scripts: [
          aScript(),
          aScript({ id: 'global-1', name: 'everywhere', scope: 'global' }),
          aScript({ id: 'other-1', floorId: 'floor-2' }),
        ],
        files: {
          '/data/floors/floor-1/scripts/db-report.mjs': 'x',
          '/data/global/scripts/everywhere.mjs': 'y',
        },
      });
      await built.service.propose('task-1', { ...PROPOSAL, name: 'other' });

      // Act
      await built.service.removeFloor('floor-1');

      // Assert
      expect({
        ids: built.service.list().map((script) => script.id),
        records: built.repository.all().map((script) => script.id),
        files: [...built.files.files.keys()],
      }).toEqual({
        ids: ['global-1', 'other-1'],
        records: ['global-1', 'other-1'],
        files: [
          '/data/floors/floor-1/scripts/db-report.mjs',
          '/data/global/scripts/everywhere.mjs',
        ],
      });
    });

    it('lists the floor’s own and the global scripts, oldest first, without missing ones', async () => {
      // Arrange
      const built = await office({
        scripts: [
          aScript({ id: 'b', name: 'b', file: 'b.sh', createdAt: '2026-12-02T10:00:00.000Z' }),
          aScript({ id: 'a', name: 'a', file: 'a.sh', scope: 'global', floorId: 'floor-2' }),
          aScript({ id: 'gone', name: 'gone', file: 'gone.sh' }),
          aScript({ id: 'f2', name: 'f2', file: 'f2.sh', floorId: 'floor-2' }),
        ],
        files: {
          '/data/floors/floor-1/scripts/b.sh': 'b',
          '/data/global/scripts/a.sh': 'a',
          '/data/floors/floor-2/scripts/f2.sh': 'f',
        },
      });

      // Act
      const block = await built.service.open({ floorId: 'floor-1' });

      // Assert
      expect(block).toEqual(
        '[Kept scripts: run one of these instead of redoing its work]\n' +
          '- a: Counts the orders. Run: node /data/global/scripts/a.sh\n' +
          '- b: Counts the orders. Run: node /data/floors/floor-1/scripts/b.sh\n\n',
      );
    });

    it('renames a proposal away from the kept script it replaced', async () => {
      // Arrange
      const built = await office({ scripts: [aScript()] });
      await built.service.propose('task-1', PROPOSAL);

      // Act
      const [updated] = await built.service.update('script-1', {
        name: 'fresh',
        description: 'Counts.',
        usage: 'node {path}',
      });

      // Assert
      expect({ file: updated!.file, replaces: updated!.replaces }).toEqual({
        file: 'fresh.mjs',
        replaces: undefined,
      });
    });

    it('keeps proposals saved without text or a staged file as empty files', async () => {
      // Arrange
      const built = await office({
        scripts: [
          aScript(),
          aScript({ id: 'new', name: 'fresh', file: 'fresh.sh', kept: false }),
          aScript({ id: 'version', kept: false, replaces: 'old-1' }),
        ],
        files: { '/data/floors/floor-1/scripts/db-report.mjs': 'old' },
      });

      // Act
      const [text] = await built.service.text('new');
      await built.service.keep('new');
      await built.service.keep('version');

      // Assert
      expect({ text, files: [...built.files.files.entries()], removed: built.removed }).toEqual({
        text: '',
        files: [
          ['/data/floors/floor-1/scripts/db-report.mjs', ''],
          ['/data/floors/floor-1/scripts/fresh.sh', ''],
        ],
        removed: [],
      });
    });

    it('keeps a second proposal of a name kept since then as a new version of it', async () => {
      // Arrange
      const built = await office();
      await built.service.propose('task-1', PROPOSAL);
      await built.service.propose('task-1', { ...PROPOSAL, description: 'Counts better.' });
      await built.service.keep('script-1');

      // Act
      const [kept] = await built.service.keep('script-2');

      // Assert
      expect({
        id: kept!.id,
        description: kept!.description,
        ids: built.service.list().map((script) => script.id),
      }).toEqual({ id: 'script-1', description: 'Counts better.', ids: ['script-1'] });
    });

    it('keeps a proposal as a new script when the one it replaced was renamed since', async () => {
      // Arrange
      const built = await office({
        scripts: [aScript()],
        files: { '/data/floors/floor-1/scripts/db-report.mjs': 'old' },
      });
      await built.service.propose('task-1', PROPOSAL);
      await built.service.update('old-1', { name: 'orders', description: 'x', usage: '{path}' });

      // Act
      const [kept] = await built.service.keep('script-1');

      // Assert
      expect({
        id: kept!.id,
        renamed: built.service.list().find((script) => script.id === 'old-1')!.file,
        files: [...built.files.files.entries()],
      }).toEqual({
        id: 'script-1',
        renamed: 'orders.mjs',
        files: [
          ['/data/floors/floor-1/scripts/orders.mjs', 'old'],
          ['/data/floors/floor-1/scripts/db-report.mjs', 'console.log(1);'],
        ],
      });
    });

    it('leaves a staged file alone once it became a link', async () => {
      // Arrange
      const built = await office();
      await built.service.propose('task-1', PROPOSAL);
      built.resolves['.cubo/scripts/db-report.mjs'] = 'src/main.ts';

      // Act
      await built.service.drop('script-1');

      // Assert
      expect(built.removed).toEqual([]);
    });

    it('notices a file deleted while the office runs as the next task starts, and one put back', async () => {
      // Arrange
      const path = '/data/floors/floor-1/scripts/db-report.mjs';
      const built = await office({ scripts: [aScript()], files: { [path]: 'x' } });
      built.files.files.delete(path);

      // Act
      const gone = await built.service.open({ floorId: 'floor-1' });
      const missing = built.service.isMissing('old-1');
      built.files.files.set(path, 'x');
      const back = await built.service.open({ floorId: 'floor-1' });

      // Assert
      expect({
        gone,
        missing,
        back: back.includes('db-report'),
        now: built.service.isMissing('old-1'),
      }).toEqual({
        gone: '',
        missing: true,
        back: true,
        now: false,
      });
    });

    it('reads a file put back after it went missing, and no longer shows it missing', async () => {
      // Arrange
      const built = await office({ scripts: [aScript()], files: {} });
      built.files.files.set('/data/floors/floor-1/scripts/db-report.mjs', 'back');

      // Act
      const [text] = await built.service.text('old-1');

      // Assert
      expect({ text, missing: built.service.isMissing('old-1') }).toEqual({
        text: 'back',
        missing: false,
      });
    });

    it('keeps one script when two proposals of a name are kept at once', async () => {
      // Arrange
      const built = await office();
      await built.service.propose('task-1', PROPOSAL);
      await built.service.propose('task-1', PROPOSAL);

      // Act
      await Promise.all([built.service.keep('script-1'), built.service.keep('script-2')]);

      // Assert
      expect(built.service.list().map((script) => [script.id, script.kept])).toEqual([
        ['script-1', true],
      ]);
    });

    it('takes at most three proposals from a task sent at once', async () => {
      // Arrange
      const built = await office();

      // Act
      await Promise.all(
        ['one', 'two', 'three', 'four'].map((name) =>
          built.service.propose('task-1', { ...PROPOSAL, name }),
        ),
      );

      // Assert
      expect(built.service.list()).toHaveLength(3);
    });

    it('gives no path for a proposal', async () => {
      // Arrange
      const built = await office();
      const [proposal] = await built.service.propose('task-1', PROPOSAL);

      // Act
      const path = built.service.pathOf(proposal!);

      // Assert
      expect(path).toBeUndefined();
    });
  });

  describe('error handling', () => {
    it('keeps the record when the file cannot be removed', async () => {
      // Arrange
      const built = await office({ scripts: [aScript()] });
      built.files.remove = async () => Fail(new StorageFailure('locked'));

      // Act
      const [, failure] = await built.service.remove('old-1');

      // Assert
      expect({ failure, records: built.repository.all().length }).toEqual({
        failure: new StorageFailure('locked'),
        records: 1,
      });
    });

    it('keeps the proposal when a new version’s record cannot be saved', async () => {
      // Arrange
      const built = await office({ scripts: [aScript()] });
      await built.service.propose('task-1', PROPOSAL);
      built.repository.failOn('save', new StorageFailure('locked'));

      // Act
      const [, failure] = await built.service.keep('script-1');

      // Assert
      expect({ failure, ids: built.service.list().map((script) => script.id) }).toEqual({
        failure: new StorageFailure('locked'),
        ids: ['old-1', 'script-1'],
      });
    });

    it('refuses a staged file that is a link, without reading it', async () => {
      // Arrange
      const built = await office({ resolves: { '.cubo/scripts/db-report.mjs': 'src/main.ts' } });

      // Act
      const [, failure] = await built.service.propose('task-1', PROPOSAL);

      // Assert
      expect({ failure, reads: built.reads, scripts: built.service.list() }).toEqual({
        failure: new InvalidKeptScriptFailure(
          'The script must be a file in .cubo/scripts/ in your folder, not a link to one elsewhere.',
          'link',
        ),
        reads: [],
        scripts: [],
      });
    });

    it('refuses a staged file that is not there', async () => {
      // Arrange
      const built = await office();
      built.service['workspace'].resolve = async () => Fail(new FileNotFoundFailure('x'));

      // Act
      const [, failure] = await built.service.propose('task-1', PROPOSAL);

      // Assert
      expect(failure).toEqual(
        new InvalidKeptScriptFailure(
          'The office cannot read .cubo/scripts/db-report.mjs in your folder.',
          'unreadable',
        ),
      );
    });

    it('keeps the old file when a new version’s record cannot be saved', async () => {
      // Arrange
      const built = await office({
        scripts: [aScript({ file: 'db-report.py' })],
        files: { '/data/floors/floor-1/scripts/db-report.py': 'print(1)' },
      });
      await built.service.propose('task-1', PROPOSAL);
      built.repository.failOn('save', new StorageFailure('locked'));

      // Act
      await built.service.keep('script-1');

      // Assert
      expect(built.files.files.get('/data/floors/floor-1/scripts/db-report.py')).toBe('print(1)');
    });

    it('answers a failure when the kept proposal cannot be forgotten', async () => {
      // Arrange
      const built = await office({ scripts: [aScript()] });
      await built.service.propose('task-1', PROPOSAL);
      built.repository.failOn('remove', new StorageFailure('locked'));

      // Act
      const [, failure] = await built.service.keep('script-1');

      // Assert
      expect(failure).toEqual(new StorageFailure('locked'));
    });

    it('moves the file back when a rename or a move cannot be saved', async () => {
      // Arrange
      const built = await office({
        scripts: [aScript()],
        files: { '/data/floors/floor-1/scripts/db-report.mjs': 'x' },
      });
      built.repository.failOn('save', new StorageFailure('locked'));

      // Act
      const [, renamed] = await built.service.update('old-1', {
        name: 'orders',
        description: 'x',
        usage: '{path}',
      });
      const [, moved] = await built.service.setScope('old-1', 'global');

      // Assert
      expect({ renamed, moved, files: [...built.files.files.keys()] }).toEqual({
        renamed: new StorageFailure('locked'),
        moved: new StorageFailure('locked'),
        files: ['/data/floors/floor-1/scripts/db-report.mjs'],
      });
    });

    it('refuses to keep for every floor a proposal whose name another floor keeps', async () => {
      // Arrange
      const built = await office({ scripts: [aScript({ floorId: 'floor-2' })] });
      await built.service.propose('task-1', PROPOSAL);
      await built.service.setScope('script-1', 'global');

      // Act
      const [, failure] = await built.service.keep('script-1');

      // Assert
      expect(failure).toEqual(
        new InvalidKeptScriptFailure(
          'A script named db-report is already kept for this floor. Rename this one or drop it.',
          'taken',
          { script: 'db-report' },
        ),
      );
    });

    it('refuses to move a script back to a floor that is gone', async () => {
      // Arrange
      const built = await office({ scripts: [aScript({ scope: 'global', floorId: 'floor-9' })] });

      // Act
      const [, failure] = await built.service.setScope('old-1', 'floor');

      // Assert
      expect(failure).toEqual(
        new InvalidKeptScriptFailure(
          'The floor this script came from is gone, so it stays shared with every floor.',
          'floorGone',
        ),
      );
    });

    it('refuses to rename or move a script whose file is gone', async () => {
      // Arrange
      const built = await office({ scripts: [aScript()], files: {} });

      // Act
      const [, renamed] = await built.service.update('old-1', {
        name: 'orders',
        description: 'x',
        usage: '{path}',
      });
      const [, moved] = await built.service.setScope('old-1', 'global');

      // Assert
      const refusal = new InvalidKeptScriptFailure(
        'The script’s file is gone: put it back, or remove the script.',
        'missing',
      );
      expect({ renamed, moved }).toEqual({ renamed: refusal, moved: refusal });
    });

    it('refuses a fourth proposal from a task', async () => {
      // Arrange
      const built = await office();
      for (const name of ['one', 'two', 'three']) {
        await built.service.propose('task-1', { ...PROPOSAL, name });
      }

      // Act
      const [, failure] = await built.service.propose('task-1', { ...PROPOSAL, name: 'four' });

      // Assert
      expect(failure).toEqual(
        new InvalidKeptScriptFailure('A task proposes at most 3 scripts.', 'proposals'),
      );
    });

    it('refuses a proposal from a task that is gone', async () => {
      // Arrange
      const built = await office({ tasks: [] });

      // Act
      const [, failure] = await built.service.propose('task-1', PROPOSAL);

      // Assert
      expect(failure).toEqual(new TaskNotFoundFailure('task-1'));
    });

    it('refuses a proposal from a task with no seat', async () => {
      // Arrange
      const built = await office({ seat: undefined });

      // Act
      const [, failure] = await built.service.propose('task-1', PROPOSAL);

      // Assert
      expect(failure).toEqual(new TaskNotFoundFailure('task-1'));
    });

    it('refuses a proposal that breaks the rules', async () => {
      // Arrange
      const built = await office();

      // Act
      const [, failure] = await built.service.propose('task-1', { ...PROPOSAL, path: 'x.mjs' });

      // Assert
      expect(failure).toBeInstanceOf(InvalidKeptScriptFailure);
    });

    it('refuses a proposal whose file cannot be read', async () => {
      // Arrange
      const built = await office({ readFails: true });

      // Act
      const [, failure] = await built.service.propose('task-1', PROPOSAL);

      // Assert
      expect(failure).toEqual(
        new InvalidKeptScriptFailure(
          'The office cannot read .cubo/scripts/db-report.mjs in your folder.',
          'unreadable',
        ),
      );
    });

    it.each([
      [{ kind: 'binary', size: 10 } as const, 'The script is not text.', 'notText'],
      [
        { kind: 'tooLarge', size: 200_000 } as const,
        'The script is larger than 100 KB.',
        'tooLarge',
      ],
    ] as const)('refuses a proposal of a %o file', async (content, message, why) => {
      // Arrange
      const built = await office({ content });

      // Act
      const [, failure] = await built.service.propose('task-1', PROPOSAL);

      // Assert
      expect({ failure, scripts: built.service.list() }).toEqual({
        failure: new InvalidKeptScriptFailure(message, why),
        scripts: [],
      });
    });

    it('keeps nothing when the file cannot be written', async () => {
      // Arrange
      const built = await office();
      await built.service.propose('task-1', PROPOSAL);
      built.files.failWrites(new StorageFailure('disk full'));

      // Act
      const [, failure] = await built.service.keep('script-1');

      // Assert
      expect({ failure, kept: built.service.list()[0]!.kept }).toEqual({
        failure: new StorageFailure('disk full'),
        kept: false,
      });
    });

    it('keeps no new version when its file cannot be written', async () => {
      // Arrange
      const built = await office({ scripts: [aScript()] });
      await built.service.propose('task-1', PROPOSAL);
      built.files.failWrites(new StorageFailure('disk full'));

      // Act
      const [, failure] = await built.service.keep('script-1');

      // Assert
      expect({ failure, ids: built.service.list().map((script) => script.id) }).toEqual({
        failure: new StorageFailure('disk full'),
        ids: ['old-1', 'script-1'],
      });
    });

    it('removes the written file when the record cannot be saved', async () => {
      // Arrange
      const built = await office();
      await built.service.propose('task-1', PROPOSAL);
      built.repository.failOn('save', new StorageFailure('locked'));

      // Act
      const [, failure] = await built.service.keep('script-1');

      // Assert
      expect({ failure, files: built.files.files.size }).toEqual({
        failure: new StorageFailure('locked'),
        files: 0,
      });
    });

    it('refuses a name another script on the floor has', async () => {
      // Arrange
      const built = await office({
        scripts: [
          aScript(),
          aScript({ id: 'g', name: 'other', file: 'other.sh', scope: 'global' }),
        ],
      });

      // Act
      const [, failure] = await built.service.update('old-1', {
        name: 'other',
        description: 'x',
        usage: '{path}',
      });

      // Assert
      expect(failure).toEqual(
        new InvalidKeptScriptFailure(
          'A script named other is already kept for this floor. Rename this one or drop it.',
          'taken',
          { script: 'other' },
        ),
      );
    });

    it('refuses a name the floor’s own script has', async () => {
      // Arrange
      const built = await office({
        scripts: [aScript(), aScript({ id: 'own', name: 'other', file: 'other.sh' })],
      });

      // Act
      const [, failure] = await built.service.update('old-1', {
        name: 'other',
        description: 'x',
        usage: '{path}',
      });

      // Assert
      expect(failure).toBeInstanceOf(InvalidKeptScriptFailure);
    });

    it('refuses details that break the rules', async () => {
      // Arrange
      const built = await office({ scripts: [aScript()] });

      // Act
      const [, failure] = await built.service.update('old-1', {
        name: 'Bad Name',
        description: 'x',
        usage: '{path}',
      });

      // Assert
      expect(failure).toBeInstanceOf(InvalidKeptScriptFailure);
    });

    it('keeps the old name when the file cannot be moved', async () => {
      // Arrange
      const built = await office({ scripts: [aScript()] });
      built.files.failWrites(new StorageFailure('locked'));

      // Act
      const [, failure] = await built.service.update('old-1', {
        name: 'renamed',
        description: 'x',
        usage: '{path}',
      });

      // Assert
      expect({ failure, name: built.service.list()[0]!.name }).toEqual({
        failure: new StorageFailure('locked'),
        name: 'db-report',
      });
    });

    it('refuses to move a script to every floor while a floor keeps its own of that name', async () => {
      // Arrange
      const built = await office({
        scripts: [aScript(), aScript({ id: 'f2', floorId: 'floor-2' })],
      });

      // Act
      const [, failure] = await built.service.setScope('old-1', 'global');

      // Assert
      expect(failure).toEqual(
        new InvalidKeptScriptFailure(
          'The floor Billing keeps its own script named db-report. Rename one of them first.',
          'clash',
          { floor: 'Billing', script: 'db-report' },
        ),
      );
    });

    it('refuses to move a script back to its floor while the floor keeps one of that name', async () => {
      // Arrange
      const built = await office({
        scripts: [aScript({ scope: 'global' }), aScript({ id: 'own' })],
      });

      // Act
      const [, failure] = await built.service.setScope('old-1', 'floor');

      // Assert
      expect(failure).toEqual(
        new InvalidKeptScriptFailure(
          'The floor orders-api keeps its own script named db-report. Rename one of them first.',
          'clash',
          { floor: 'orders-api', script: 'db-report' },
        ),
      );
    });

    it('names a floor that is gone by its id', async () => {
      // Arrange
      const built = await office({
        scripts: [aScript(), aScript({ id: 'f9', floorId: 'floor-9' })],
      });

      // Act
      const [, failure] = await built.service.setScope('old-1', 'global');

      // Assert
      expect(failure).toEqual(
        new InvalidKeptScriptFailure(
          'The floor floor-9 keeps its own script named db-report. Rename one of them first.',
          'clash',
          { floor: 'floor-9', script: 'db-report' },
        ),
      );
    });

    it('keeps the scope when the file cannot be moved', async () => {
      // Arrange
      const built = await office({ scripts: [aScript()] });
      built.files.failWrites(new StorageFailure('locked'));

      // Act
      const [, failure] = await built.service.setScope('old-1', 'global');

      // Assert
      expect(failure).toEqual(new StorageFailure('locked'));
    });

    it('shows a script whose file is gone as missing, reads no text and still removes it', async () => {
      // Arrange
      const built = await office({ scripts: [aScript()], files: {} });

      // Act
      const missing = built.service.isMissing('old-1');
      const block = await built.service.open({ floorId: 'floor-1' });
      const [, text] = await built.service.text('old-1');
      const [, removed] = await built.service.remove('old-1');

      // Assert
      expect({ missing, block, text, removed }).toEqual({
        missing: true,
        block: '',
        text: new KeptScriptNotFoundFailure('old-1'),
        removed: undefined,
      });
    });

    it('marks a script missing when its file is gone as it is read', async () => {
      // Arrange
      const built = await office({
        scripts: [aScript()],
        files: { '/data/floors/floor-1/scripts/db-report.mjs': 'x' },
      });
      built.files.files.clear();

      // Act
      const [, failure] = await built.service.text('old-1');

      // Assert
      expect({ failure, missing: built.service.isMissing('old-1') }).toEqual({
        failure: new KeptScriptNotFoundFailure('old-1'),
        missing: true,
      });
    });

    it('passes on a storage failure while reading a kept script', async () => {
      // Arrange
      const built = await office({ scripts: [aScript()] });
      built.files.read = async () => Fail(new StorageFailure('locked'));
      built.service['missing'].clear();

      // Act
      const [, failure] = await built.service.text('old-1');

      // Assert
      expect(failure).toEqual(new StorageFailure('locked'));
    });

    it.each([
      ['keep', (service: KeptScriptsService) => service.keep('nope')],
      ['drop', (service: KeptScriptsService) => service.drop('nope')],
      ['remove', (service: KeptScriptsService) => service.remove('nope')],
      ['text', (service: KeptScriptsService) => service.text('nope')],
      ['setScope', (service: KeptScriptsService) => service.setScope('nope', 'global')],
      [
        'update',
        (service: KeptScriptsService) =>
          service.update('nope', { name: 'a', description: 'b', usage: '{path}' }),
      ],
    ])('answers %s of a script that is not there as not found', async (_, act) => {
      // Arrange
      const built = await office();

      // Act
      const [, failure] = await act(built.service);

      // Assert
      expect(failure).toEqual(new KeptScriptNotFoundFailure('nope'));
    });

    it('passes on a storage failure while dropping or removing', async () => {
      // Arrange
      const built = await office({ scripts: [aScript()] });
      await built.service.propose('task-1', { ...PROPOSAL, name: 'other' });
      built.repository.failOn('remove', new StorageFailure('locked'));

      // Act
      const [, dropped] = await built.service.drop('script-1');
      const [, removed] = await built.service.remove('old-1');

      // Assert
      expect({ dropped, removed }).toEqual({
        dropped: new StorageFailure('locked'),
        removed: new StorageFailure('locked'),
      });
    });

    it('refuses to drop a kept script', async () => {
      // Arrange
      const built = await office({ scripts: [aScript()] });

      // Act
      const [, failure] = await built.service.drop('old-1');

      // Assert
      expect(failure).toEqual(
        new InvalidKeptScriptFailure(
          'Only a proposal is dropped; remove a kept script.',
          'dropKept',
        ),
      );
    });

    it('passes on a storage failure while saving a proposal', async () => {
      // Arrange
      const built = await office();
      built.repository.failOn('save', new StorageFailure('locked'));

      // Act
      const [, failure] = await built.service.propose('task-1', PROPOSAL);

      // Assert
      expect(failure).toEqual(new StorageFailure('locked'));
    });

    it('passes on a storage failure while loading', async () => {
      // Arrange
      const built = await office();
      built.repository.failOn('list', new StorageFailure('locked'));

      // Act
      const [, failure] = await built.service.load();

      // Assert
      expect(failure).toEqual(new StorageFailure('locked'));
    });
  });
});
