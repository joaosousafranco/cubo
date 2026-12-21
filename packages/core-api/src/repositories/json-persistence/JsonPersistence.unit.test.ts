import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { mock } from '@jsfsi-core/ts-crossplatform';

import type { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';

import { DEFAULT_SETTINGS } from '../../domain/models/OfficeSettings';
import { StorageFailure } from '../../domain/models/StorageFailure';
import { StoredIds } from '../../domain/models/StoredIds';
import { FloorDataFiles } from '../floor-split-repository/FloorDataFiles';
import { JsonChatTranscriptStore } from '../json-chat-transcript-store/JsonChatTranscriptStore';
import { JsonFileRepository } from '../json-file-repository/JsonFileRepository';
import { JsonNameTurnStore } from '../json-name-turn-store/JsonNameTurnStore';
import { JsonNoticeStore } from '../json-notice-store/JsonNoticeStore';
import { JsonSettingsStore } from '../json-settings-store/JsonSettingsStore';
import { JsonTaskTranscriptStore } from '../json-task-transcript-store/JsonTaskTranscriptStore';
import { JsonUsageStore } from '../json-usage-store/JsonUsageStore';

type Item = { readonly id: string; readonly value: number };

let folder: string;

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'cubo-'));
});

afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

function dataFolder(root: string): OfficeDataFolder {
  return mock<OfficeDataFolder>({
    path: (...segments: string[]) => join(root, ...segments),
    floorPath: (floorId: string, ...segments: string[]) =>
      join(root, 'floors', floorId, ...segments),
    globalPath: (...segments: string[]) => join(root, 'global', ...segments),
  });
}

async function fileContent(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, 'utf8'));
}

describe('JSON persistence', () => {
  describe('JsonFileRepository', () => {
    it('starts empty, then saves, reads, updates and removes items', async () => {
      const path = join(folder, 'nested', 'items.json');
      const repository = new JsonFileRepository<Item>(path);

      const [empty] = await repository.list();
      await repository.save({ id: 'a', value: 1 });
      await repository.save({ id: 'b', value: 2 });
      await repository.save({ id: 'a', value: 3 });
      await repository.remove('b');
      const [found] = await repository.get('a');

      expect(empty).toEqual([]);
      expect(found).toEqual({ id: 'a', value: 3 });
      expect(await fileContent(path)).toEqual([{ id: 'a', value: 3 }]);
    });

    it('reads what an earlier run saved', async () => {
      const path = join(folder, 'items.json');
      await new JsonFileRepository<Item>(path).save({ id: 'a', value: 1 });

      const [items] = await new JsonFileRepository<Item>(path).list();

      expect(items).toEqual([{ id: 'a', value: 1 }]);
    });

    it.skipIf(process.platform === 'win32')(
      'keeps its files readable by the owner only, as they can hold API keys',
      async () => {
        const path = join(folder, 'private', 'harnesses.json');

        await new JsonFileRepository<Item>(path).save({ id: 'a', value: 1 });

        expect({
          file: (await stat(path)).mode & 0o777,
          folder: (await stat(join(folder, 'private'))).mode & 0o777,
        }).toEqual({ file: 0o600, folder: 0o700 });
      },
    );

    it('writes the latest state once when saves come quickly', async () => {
      const path = join(folder, 'items.json');
      const repository = new JsonFileRepository<Item>(path);

      await Promise.all([1, 2, 3, 4].map((value) => repository.save({ id: 'a', value })));

      expect(await fileContent(path)).toEqual([{ id: 'a', value: 4 }]);
    });

    it.each([
      ['broken JSON', '{nope'],
      ['something that is not a list', '{"id":"a"}'],
    ])('reports a file with %s', async (_, content) => {
      const path = join(folder, 'items.json');
      await writeFile(path, content);
      const repository = new JsonFileRepository<Item>(path);

      const results = await Promise.all([
        repository.list(),
        repository.get('a'),
        repository.save({ id: 'a', value: 1 }),
        repository.remove('a'),
      ]);

      for (const [, failure] of results) expect(failure).toBeInstanceOf(StorageFailure);
    });

    it('reports a file it cannot write', async () => {
      await mkdir(join(folder, 'items.json'));
      const repository = new JsonFileRepository<Item>(join(folder, 'items.json'));

      const [, failure] = await repository.save({ id: 'a', value: 1 });

      expect(failure).toBeInstanceOf(StorageFailure);
    });
  });

  describe('JsonTaskTranscriptStore and JsonChatTranscriptStore', () => {
    const entry = {
      kind: 'notice',
      id: 'n1',
      severity: 'info',
      text: 'Hi',
      at: '2026-12-11T10:00:00.000Z',
    } as const;

    const stores = [
      [
        'a task',
        (root: string, files = new FloorDataFiles(dataFolder(root))) =>
          new JsonTaskTranscriptStore(dataFolder(root), files, new StoredIds()),
        (root: string) => join(root, 'floors', 'floor-1', 'tasks', 'task-1', 'transcript.json'),
        'in its task folder',
      ],
      [
        'a chat',
        (root: string, files = new FloorDataFiles(dataFolder(root))) =>
          new JsonChatTranscriptStore(dataFolder(root), files, new StoredIds()),
        (root: string) => join(root, 'floors', 'floor-1', 'chat-transcripts', 'task-1.json'),
        'in its floor folder',
      ],
    ] as const;

    it.each(stores)(
      'writes no transcript of %s into a floor removed this run',
      async (_, storeOver, pathOf) => {
        // Arrange
        const files = new FloorDataFiles(dataFolder(folder));
        const store = storeOver(folder, files);
        await files.remove('floor-1');

        // Act
        const [, failure] = await store.save('floor-1', 'task-1', [entry]);

        // Assert
        expect({ failure, file: await stat(pathOf(folder)).catch(() => 'missing') }).toEqual({
          failure: undefined,
          file: 'missing',
        });
      },
    );

    it("keeps a task's transcript in its task folder", async () => {
      // Arrange
      const store = new JsonTaskTranscriptStore(
        dataFolder(folder),
        new FloorDataFiles(dataFolder(folder)),
        new StoredIds(),
      );

      // Act
      await store.save('floor-1', 'task-1', [entry]);

      // Assert
      expect(
        await fileContent(join(folder, 'floors', 'floor-1', 'tasks', 'task-1', 'transcript.json')),
      ).toEqual([entry]);
    });

    it("keeps a chat's transcript in its floor folder", async () => {
      // Arrange
      const store = new JsonChatTranscriptStore(
        dataFolder(folder),
        new FloorDataFiles(dataFolder(folder)),
        new StoredIds(),
      );

      // Act
      await store.save('floor-1', 'chat-1', [entry]);

      // Assert
      expect(
        await fileContent(join(folder, 'floors', 'floor-1', 'chat-transcripts', 'chat-1.json')),
      ).toEqual([entry]);
    });

    it.each(stores)('saves, loads and removes the transcript of %s', async (_, make, pathOf) => {
      // Arrange
      const store = make(folder);

      // Act
      const [empty] = await store.load('floor-1', 'task-1');
      await store.save('floor-1', 'task-1', [entry]);
      await store.save('floor-1', 'task-1', [entry, { ...entry, id: 'n2' }]);
      const [saved] = await store.load('floor-1', 'task-1');
      const [otherFloor] = await store.load('floor-2', 'task-1');
      await store.remove('floor-1', 'task-1');
      const [removed] = await store.load('floor-1', 'task-1');

      // Assert
      expect({
        empty,
        saved,
        otherFloor,
        removed,
        left: await stat(pathOf(folder)).catch(() => null),
      }).toEqual({
        empty: [],
        saved: [entry, { ...entry, id: 'n2' }],
        otherFloor: [],
        removed: [],
        left: null,
      });
    });

    it.each(stores)(
      'removes the transcript of %s only after its pending write',
      async (_, make, pathOf) => {
        // Arrange
        const store = make(folder);
        const saving = store.save('floor-1', 'task-1', [entry]);

        // Act
        const [, failure] = await store.remove('floor-1', 'task-1');
        await saving;

        // Assert
        expect({ failure, left: await stat(pathOf(folder)).catch(() => null) }).toEqual({
          failure: undefined,
          left: null,
        });
      },
    );

    it.each(stores)(
      'keeps a transcript of %s saved while its remove waited',
      async (_, make, pathOf) => {
        // Arrange
        const store = make(folder);
        const saving = store.save('floor-1', 'task-1', [entry]);
        const removing = store.remove('floor-1', 'task-1');

        // Act
        const [, failure] = await store.save('floor-1', 'task-1', [{ ...entry, id: 'n2' }]);
        await Promise.all([saving, removing]);

        // Assert
        expect({ failure, content: await fileContent(pathOf(folder)) }).toEqual({
          failure: undefined,
          content: [{ ...entry, id: 'n2' }],
        });
      },
    );

    it.each(stores)('lets go of the file of %s once its remove has run', async (_, make) => {
      // Arrange
      const store = make(folder);
      await store.save('floor-1', 'task-1', [entry]);

      // Act
      await store.remove('floor-1', 'task-1');

      // Assert
      expect(store['files'].get('floor-1')?.size).toBe(0);
    });

    it.each(stores)(
      'keeps the file of %s known while a save that followed its remove still runs',
      async (_, make, pathOf) => {
        // Arrange
        const store = make(folder);
        const saving = store
          .save('floor-1', 'task-1', [entry])
          .then(() => store.save('floor-1', 'task-1', [{ ...entry, id: 'n2' }]));

        // Act
        await store.remove('floor-1', 'task-1');
        const known = store['files'].get('floor-1')?.size;
        await saving;

        // Assert
        expect({ known, content: await fileContent(pathOf(folder)) }).toEqual({
          known: 1,
          content: [{ ...entry, id: 'n2' }],
        });
      },
    );

    it.each(stores)('refuses an unsafe floor id or id for %s', async (_, make) => {
      // Arrange
      const store = make(folder);

      // Act
      const results = await Promise.all([
        store.load('../x', 'task-1'),
        store.save('floor-1', '../x', []),
        store.remove('floor-1', 'a/b'),
        store.save('a/b', 'task-1', []),
        store.remove('..', 'task-1'),
      ]);

      // Assert
      for (const [, failure] of results) expect(failure).toEqual(expect.any(StorageFailure));
    });

    it.each(stores)(
      'reports transcripts of %s it cannot read or remove',
      async (_, make, pathOf) => {
        // Arrange
        const path = pathOf(folder);
        await mkdir(join(path, '..'), { recursive: true });
        await writeFile(path, '{nope');
        await mkdir(join(folder, 'floors', 'floor-2'), { recursive: true });
        await writeFile(join(folder, 'floors', 'floor-2', 'tasks'), 'x');
        await writeFile(join(folder, 'floors', 'floor-2', 'chat-transcripts'), 'x');
        const store = make(folder);

        // Act
        const [, readFailure] = await store.load('floor-1', 'task-1');
        const [, removeFailure] = await store.remove('floor-2', 'task-1');

        // Assert
        expect(readFailure).toBeInstanceOf(StorageFailure);
        expect(removeFailure).toBeInstanceOf(StorageFailure);
      },
    );

    it.each(stores)('loads nothing when the file of %s is not a list', async (_, make, pathOf) => {
      // Arrange
      const path = pathOf(folder);
      await mkdir(join(path, '..'), { recursive: true });
      await writeFile(path, '{"a":1}');

      // Act
      const [entries] = await make(folder).load('floor-1', 'task-1');

      // Assert
      expect(entries).toEqual([]);
    });

    it.each(stores)('forgets a floor after its writes for %s', async (_, make, pathOf) => {
      // Arrange
      const store = make(folder);
      const writing = store.save('floor-1', 'task-1', [entry]);
      await store.save('floor-2', 'task-1', [entry]);

      // Act
      await store.forgetFloor('floor-1');
      await store.forgetFloor('never-written');

      // Assert
      expect(await fileContent(pathOf(folder))).toEqual([entry]);
      await writing;
    });

    it.each(stores)(
      'is forgotten of a floor when that floor is removed, for %s',
      async (_, make) => {
        // Arrange
        const files = new FloorDataFiles(dataFolder(folder));
        const store = make(folder, files);
        const forget = vi.spyOn(store, 'forgetFloor');

        // Act
        await files.remove('floor-1');

        // Assert
        expect(forget).toHaveBeenCalledWith('floor-1');
      },
    );
  });

  describe('JsonSettingsStore', () => {
    it('has no settings until they are saved', async () => {
      const store = new JsonSettingsStore(dataFolder(folder));

      const [before] = await store.load();
      await store.save({
        ...DEFAULT_SETTINGS,
        maxWorking: 6,
        preferences: { theme: 'dark', lastFloor: 'floor-1' },
      });
      const [after] = await store.load();

      expect(before).toBeUndefined();
      expect(after).toEqual({
        ...DEFAULT_SETTINGS,
        maxWorking: 6,
        preferences: { theme: 'dark', lastFloor: 'floor-1' },
      });
    });

    it('keeps the compaction limits', async () => {
      const store = new JsonSettingsStore(dataFolder(folder));
      const compaction = {
        betweenTurns: { enabled: false, tokens: 120_000 },
        midTurn: { enabled: true, tokens: 250_000 },
      };

      await store.save({ ...DEFAULT_SETTINGS, compaction });
      const [after] = await store.load();

      expect(after?.compaction).toEqual(compaction);
    });

    it('reports settings it cannot write', async () => {
      await writeFile(join(folder, 'blocker'), 'x');
      const store = new JsonSettingsStore(dataFolder(join(folder, 'blocker')));

      const [, failure] = await store.save(DEFAULT_SETTINGS);

      expect(failure).toBeInstanceOf(StorageFailure);
    });

    it('keeps the valid stored settings and ignores invalid files', async () => {
      const path = join(folder, 'global', 'settings.json');
      await mkdir(join(folder, 'global'), { recursive: true });
      const store = new JsonSettingsStore(dataFolder(folder));

      await writeFile(path, JSON.stringify({ autoHire: false }));
      const [partial] = await store.load();
      await writeFile(path, JSON.stringify({ maxWorking: 999 }));
      const [invalid] = await store.load();
      await writeFile(path, '{nope');
      const [, failure] = await store.load();

      expect(partial).toEqual({ autoHire: false });
      expect(invalid).toBeUndefined();
      expect(failure).toBeInstanceOf(StorageFailure);
    });
  });

  describe('JsonNameTurnStore', () => {
    it('has no turn until one is saved, then reads it back', async () => {
      // Arrange
      const store = new JsonNameTurnStore(dataFolder(folder));

      // Act
      const [before] = await store.load();
      await store.save(7);
      const [after] = await new JsonNameTurnStore(dataFolder(folder)).load();

      // Assert
      expect({ before, after }).toEqual({ before: undefined, after: 7 });
    });

    it('ignores a file that holds no turn and reports one it cannot read', async () => {
      // Arrange
      const path = join(folder, 'global', 'hire-names.json');
      await mkdir(join(folder, 'global'), { recursive: true });
      await writeFile(path, JSON.stringify({ next: -2 }));
      const [invalid] = await new JsonNameTurnStore(dataFolder(folder)).load();
      await writeFile(path, '{nope');

      // Act
      const [, failure] = await new JsonNameTurnStore(dataFolder(folder)).load();

      // Assert
      expect({ invalid, failure: failure instanceof StorageFailure }).toEqual({
        invalid: undefined,
        failure: true,
      });
    });
  });

  describe('JsonNoticeStore', () => {
    const notice = {
      kind: 'released' as const,
      name: 'Rita',
      agentTypeId: 'software-engineer',
      id: 'n-1',
      at: '2026-12-11T10:00:00.000Z',
      read: false,
    };

    it('has no notices until they are saved, then reads them back', async () => {
      // Arrange
      const store = new JsonNoticeStore(dataFolder(folder));

      // Act
      const [before] = await store.load();
      await store.save([notice]);
      const [after] = await store.load();

      // Assert
      expect({ before, after }).toEqual({ before: [], after: [notice] });
    });

    it('leaves out notices it cannot read and reports a broken file', async () => {
      // Arrange
      const path = join(folder, 'global', 'notices.json');
      await mkdir(join(folder, 'global'), { recursive: true });
      const store = new JsonNoticeStore(dataFolder(folder));

      // Act
      await writeFile(path, JSON.stringify([notice, { kind: 'nope' }]));
      const [some] = await store.load();
      await writeFile(path, JSON.stringify({ not: 'a list' }));
      const [none] = await store.load();
      await writeFile(path, '{nope');
      const [, failure] = await store.load();

      // Assert
      expect({ some, none, failure }).toEqual({
        some: [notice],
        none: [],
        failure: expect.any(StorageFailure),
      });
    });
  });

  describe('JsonUsageStore', () => {
    const entry = {
      day: '2026-12-11',
      floorId: 'floor-1',
      subject: {
        kind: 'task' as const,
        id: 'task-1',
        title: 'Fix it',
        agentTypeId: 'software-engineer',
      },
      turns: 1,
      input: 10,
      output: 5,
      cachedRead: 0,
      cachedWrite: 0,
      total: 15,
      resent: 0,
      compactions: 2,
      freed: 460_000,
    };

    async function aFloor(files: FloorDataFiles, id: string): Promise<void> {
      await mkdir(join(folder, 'floors', id), { recursive: true });
      await writeFile(join(folder, 'floors', id, 'floor.json'), JSON.stringify({ id }));
      expect(await files.floorIds()).toContain(id);
    }

    it('neither reads nor writes a floor folder copied in under another name', async () => {
      // Arrange
      const files = new FloorDataFiles(dataFolder(folder));
      await aFloor(files, 'floor-1');
      await writeFile(join(folder, 'floors', 'floor-1', 'usage.json'), JSON.stringify([entry]));
      const copy = join(folder, 'floors', 'floor-1 copy');
      await mkdir(copy, { recursive: true });
      await writeFile(join(copy, 'floor.json'), JSON.stringify({ id: 'floor-1' }));
      const copied = JSON.stringify([entry]);
      await writeFile(join(copy, 'usage.json'), copied);
      const store = new JsonUsageStore(dataFolder(folder), files);

      // Act
      const [loaded] = await store.load();
      await store.save([entry]);

      // Assert
      expect({ loaded, copy: await readFile(join(copy, 'usage.json'), 'utf8') }).toEqual({
        loaded: [entry],
        copy: copied,
      });
    });

    it('writes nothing into a floor removed after the save read the floors', async () => {
      // Arrange
      const files = new FloorDataFiles(dataFolder(folder));
      await aFloor(files, 'floor-1');
      const store = new JsonUsageStore(dataFolder(folder), files);
      const ids = await files.floorIds();
      let open = () => {};
      const gate = new Promise<void>((resolve) => {
        open = resolve;
      });
      vi.spyOn(files, 'floorIds').mockImplementationOnce(async () => {
        await gate;
        return ids;
      });

      // Act
      const saving = store.save([entry]);
      await files.remove('floor-1');
      open();
      const [, failure] = await saving;

      // Assert
      expect({
        failure,
        folder: await stat(join(folder, 'floors', 'floor-1')).catch(() => 'missing'),
      }).toEqual({ failure: undefined, folder: 'missing' });
    });

    it('reads back the harness and model of a row, and a row saved before they were recorded', async () => {
      // Arrange
      const files = new FloorDataFiles(dataFolder(folder));
      await aFloor(files, 'floor-1');
      const store = new JsonUsageStore(dataFolder(folder), files);
      const run = { ...entry, harnessId: 'claude-code', modelId: 'opus', modelName: 'Opus' };

      // Act
      await store.save([entry, run]);
      const [loaded] = await store.load();

      // Assert
      expect(loaded).toEqual([entry, run]);
    });

    it('has no entries until they are saved, then reads them back', async () => {
      // Arrange
      const files = new FloorDataFiles(dataFolder(folder));
      await aFloor(files, 'floor-1');
      const store = new JsonUsageStore(dataFolder(folder), files);

      // Act
      const [before] = await store.load();
      await store.save([entry]);
      const [after] = await store.load();

      // Assert
      expect({ before, after }).toEqual({ before: [], after: [entry] });
    });

    it('saves each floor’s entries to its own usage file', async () => {
      // Arrange
      const files = new FloorDataFiles(dataFolder(folder));
      await aFloor(files, 'floor-1');
      await aFloor(files, 'floor-2');
      const store = new JsonUsageStore(dataFolder(folder), files);
      const other = { ...entry, floorId: 'floor-2' };

      // Act
      await store.save([entry, other]);

      // Assert
      expect({
        first: await fileContent(join(folder, 'floors', 'floor-1', 'usage.json')),
        second: await fileContent(join(folder, 'floors', 'floor-2', 'usage.json')),
      }).toEqual({ first: [entry], second: [other] });
    });

    it('loads the entries of every floor', async () => {
      // Arrange
      const files = new FloorDataFiles(dataFolder(folder));
      await aFloor(files, 'floor-1');
      await aFloor(files, 'floor-2');
      await aFloor(files, 'floor-3');
      const other = { ...entry, floorId: 'floor-2' };
      await writeFile(join(folder, 'floors', 'floor-1', 'usage.json'), JSON.stringify([entry]));
      await writeFile(join(folder, 'floors', 'floor-2', 'usage.json'), JSON.stringify([other]));
      const store = new JsonUsageStore(dataFolder(folder), files);

      // Act
      const [loaded] = await store.load();

      // Assert
      expect(loaded).toEqual([entry, other]);
    });

    it('does not write a floor that has no folder', async () => {
      // Arrange
      const files = new FloorDataFiles(dataFolder(folder));
      await aFloor(files, 'floor-1');
      const store = new JsonUsageStore(dataFolder(folder), files);

      // Act
      await store.save([entry, { ...entry, floorId: 'gone' }]);

      // Assert
      expect({
        kept: await fileContent(join(folder, 'floors', 'floor-1', 'usage.json')),
        gone: await stat(join(folder, 'floors', 'gone')).catch(() => 'missing'),
      }).toEqual({ kept: [entry], gone: 'missing' });
    });

    it('leaves out entries it cannot read and a floor’s file that does not parse', async () => {
      // Arrange
      const files = new FloorDataFiles(dataFolder(folder));
      await aFloor(files, 'floor-1');
      await aFloor(files, 'floor-2');
      const path = join(folder, 'floors', 'floor-1', 'usage.json');
      const broken = join(folder, 'floors', 'floor-2', 'usage.json');
      const store = new JsonUsageStore(dataFolder(folder), files);

      // Act
      await writeFile(path, JSON.stringify([entry, { ...entry, day: 'yesterday' }]));
      await writeFile(broken, '{nope');
      const [some, someFailure] = await store.load();
      await writeFile(path, JSON.stringify({ not: 'a list' }));
      const [none] = await store.load();

      // Assert
      expect({ some, someFailure, none }).toEqual({
        some: [entry],
        someFailure: undefined,
        none: [],
      });
    });

    it('lets go of a floor’s file once its pending write is done', async () => {
      // Arrange
      const files = new FloorDataFiles(dataFolder(folder));
      await aFloor(files, 'floor-1');
      const store = new JsonUsageStore(dataFolder(folder), files);
      const pending = store.save([entry]);

      // Act
      await store.forgetFloor('floor-1');
      await store.forgetFloor('never-written');
      const [saved] = await pending;

      // Assert
      expect(saved).toBeUndefined();
      expect(await fileContent(join(folder, 'floors', 'floor-1', 'usage.json'))).toEqual([entry]);
    });

    it('does not overwrite a damaged usage file', async () => {
      // Arrange
      const files = new FloorDataFiles(dataFolder(folder));
      await aFloor(files, 'floor-1');
      await aFloor(files, 'floor-2');
      const damaged = join(folder, 'floors', 'floor-1', 'usage.json');
      await writeFile(damaged, '{nope');
      const store = new JsonUsageStore(dataFolder(folder), files);
      await store.load();

      // Act
      const [, failure] = await store.save([entry, { ...entry, floorId: 'floor-2' }]);

      // Assert
      expect({
        content: await readFile(damaged, 'utf8'),
        other: await fileContent(join(folder, 'floors', 'floor-2', 'usage.json')),
        failure: failure instanceof StorageFailure && String(failure.error),
      }).toEqual({
        content: '{nope',
        other: [{ ...entry, floorId: 'floor-2' }],
        failure: expect.stringContaining(damaged),
      });
    });

    it('does not overwrite a usage file that is not a list', async () => {
      // Arrange
      const files = new FloorDataFiles(dataFolder(folder));
      await aFloor(files, 'floor-1');
      const path = join(folder, 'floors', 'floor-1', 'usage.json');
      await writeFile(path, JSON.stringify({ not: 'a list' }));
      const store = new JsonUsageStore(dataFolder(folder), files);
      await store.load();

      // Act
      const [, failure] = await store.save([entry]);

      // Assert
      expect({ content: await fileContent(path), failed: failure !== undefined }).toEqual({
        content: { not: 'a list' },
        failed: true,
      });
    });

    it('does not write a forgotten floor with no entries', async () => {
      // Arrange
      const files = new FloorDataFiles(dataFolder(folder));
      await aFloor(files, 'floor-1');
      const path = join(folder, 'floors', 'floor-1', 'usage.json');
      const store = new JsonUsageStore(dataFolder(folder), files);
      await store.save([entry]);
      await store.forgetFloor('floor-1');
      await rm(path);

      // Act
      await store.save([]);

      // Assert
      expect(await stat(path).catch(() => 'missing')).toBe('missing');
    });

    it('does not create a usage file for a floor with no usage', async () => {
      // Arrange
      const files = new FloorDataFiles(dataFolder(folder));
      await aFloor(files, 'floor-1');
      await aFloor(files, 'floor-2');
      const store = new JsonUsageStore(dataFolder(folder), files);
      await store.load();

      // Act
      await store.save([entry]);

      // Assert
      expect(
        await stat(join(folder, 'floors', 'floor-2', 'usage.json')).catch(() => 'missing'),
      ).toBe('missing');
    });

    it('clears a known floor whose entries are gone', async () => {
      // Arrange
      const files = new FloorDataFiles(dataFolder(folder));
      await aFloor(files, 'floor-1');
      const store = new JsonUsageStore(dataFolder(folder), files);
      await store.save([entry]);

      // Act
      await store.save([]);

      // Assert
      expect(await fileContent(join(folder, 'floors', 'floor-1', 'usage.json'))).toEqual([]);
    });

    it('reports a floor’s file it fails to write', async () => {
      // Arrange
      const files = new FloorDataFiles(dataFolder(folder));
      await aFloor(files, 'floor-1');
      await mkdir(join(folder, 'floors', 'floor-1', 'usage.json'));
      const store = new JsonUsageStore(dataFolder(folder), files);

      // Act
      const [, failure] = await store.save([entry]);

      // Assert
      expect(failure).toBeInstanceOf(StorageFailure);
    });

    it('names every floor’s file it fails to write', async () => {
      // Arrange
      const files = new FloorDataFiles(dataFolder(folder));
      await aFloor(files, 'floor-1');
      await aFloor(files, 'floor-2');
      const damaged = join(folder, 'floors', 'floor-1', 'usage.json');
      const blocked = join(folder, 'floors', 'floor-2', 'usage.json');
      await writeFile(damaged, '{nope');
      await mkdir(join(blocked, 'inside'), { recursive: true });
      const store = new JsonUsageStore(dataFolder(folder), files);
      await store.load();

      // Act
      const [, failure] = await store.save([entry, { ...entry, floorId: 'floor-2' }]);

      // Assert
      const message = failure instanceof StorageFailure ? String(failure.error) : '';
      expect({ damaged: message.includes(damaged), blocked: message.includes(blocked) }).toEqual({
        damaged: true,
        blocked: true,
      });
    });

    it('starts with no usage when no floor’s file can be read', async () => {
      // Arrange
      const files = new FloorDataFiles(dataFolder(folder));
      await aFloor(files, 'floor-1');
      await aFloor(files, 'floor-2');
      await mkdir(join(folder, 'floors', 'floor-1', 'usage.json'));
      await mkdir(join(folder, 'floors', 'floor-2', 'usage.json'));
      const store = new JsonUsageStore(dataFolder(folder), files);

      // Act
      const [loaded, failure] = await store.load();
      const [, saveFailure] = await store.save([entry]);

      // Assert
      expect({ loaded, failure, writeRefused: saveFailure instanceof StorageFailure }).toEqual({
        loaded: [],
        failure: undefined,
        writeRefused: true,
      });
    });

    it('loads the floors it can read when another floor’s file cannot be read', async () => {
      // Arrange
      const files = new FloorDataFiles(dataFolder(folder));
      await aFloor(files, 'floor-1');
      await aFloor(files, 'floor-2');
      await writeFile(join(folder, 'floors', 'floor-1', 'usage.json'), JSON.stringify([entry]));
      await mkdir(join(folder, 'floors', 'floor-2', 'usage.json'));
      const store = new JsonUsageStore(dataFolder(folder), files);

      // Act
      const [loaded, failure] = await store.load();

      // Assert
      expect({ loaded, failure }).toEqual({ loaded: [entry], failure: undefined });
    });
  });
});
