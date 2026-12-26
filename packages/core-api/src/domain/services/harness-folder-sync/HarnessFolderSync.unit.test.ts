import { Fail, mock, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { aFloor, anAgentType } from '../../../../test/builders';
import { InMemoryRepository } from '../../../../test/InMemoryRepository';
import { TestModels } from '../../../../test/TestModels';
import { RecordingEvents } from '../../../../test/TestSystem';
import type { AgentType } from '../../models/AgentType';
import { FileExistsFailure } from '../../models/FileExistsFailure';
import { FileNotFoundFailure } from '../../models/FileNotFoundFailure';
import { FileNotReadableFailure } from '../../models/FileNotReadableFailure';
import type { EntryKind, FileContent, Listing, RawFile } from '../../models/Files';
import type { Floor } from '../../models/Floor';
import { InvalidPathFailure } from '../../models/InvalidPathFailure';
import type { MaterializedSet } from '../../models/MaterializedSet';
import { DEFAULT_SETTINGS } from '../../models/OfficeSettings';
import type { Skill } from '../../models/Skill';
import { StorageFailure } from '../../models/StorageFailure';
import type { FileChangeFailure, FileFailure, WorkspaceFiles } from '../../ports/WorkspaceFiles';
import type { SettingsService } from '../settings-service/SettingsService';
import type { SkillLibrary } from '../skill-library/SkillLibrary';
import { HarnessFolderSync } from './HarnessFolderSync';

const models = new TestModels();

type Paths = { readonly paths: readonly string[]; readonly truncated: boolean };

const NOW = '2026-12-14T00:00:00.000Z';
const SETTINGS = mock<SettingsService>({
  current: () => ({ ...DEFAULT_SETTINGS, officeHarnessId: 'claude-code' }),
});
const skillsOf = (skills: Skill[]) => mock<SkillLibrary>({ list: () => skills });

function aSkill(overrides: Partial<Skill> = {}): Skill {
  return {
    id: 'review',
    description: 'Reviews a change',
    userInvocable: false,
    text: '---\nname: review\ndescription: Reviews a change\n---\nRead the diff.',
    builtIn: false,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

/**
 * A workspace held in memory, mirroring the port: a folder or file already there refuses a fresh one; a link is removed
 * by itself, a folder only when empty.
 */
class FakeFiles implements WorkspaceFiles {
  readonly written = new Map<string, string>();
  /** Files and links removed, in order. */
  readonly removed: string[] = [];
  /** Folders removed once empty, in order. */
  readonly removedFolders: string[] = [];
  private readonly files = new Set<string>();
  private readonly folders = new Set<string>();
  private readonly links = new Set<string>();
  failCreate?: { readonly path: string; readonly failure: FileChangeFailure };
  failWrite?: { readonly path: string; readonly failure: FileFailure };
  readonly failKind = new Map<string, FileFailure>();
  readonly failRead = new Map<string, FileFailure>();
  readonly failUnlink = new Map<string, FileFailure>();
  readonly binary = new Set<string>();

  async create(
    _root: string,
    path: string,
    kind: 'file' | 'folder',
  ): Promise<Result<void, FileChangeFailure>> {
    if (this.failCreate?.path === path) return Fail(this.failCreate.failure);
    if (this.files.has(path) || this.folders.has(path)) return Fail(new FileExistsFailure(path));
    if (kind === 'folder') this.folders.add(path);
    else {
      this.files.add(path);
      this.written.set(path, '');
    }
    return Ok(undefined);
  }

  async write(_root: string, path: string, text: string): Promise<Result<void, FileFailure>> {
    if (this.failWrite?.path === path) return Fail(this.failWrite.failure);
    this.written.set(path, text);
    return Ok(undefined);
  }

  /** A link the user put at a path, in place of what was there. */
  link(path: string): void {
    this.files.delete(path);
    this.written.delete(path);
    this.links.add(path);
  }

  /** A folder the user put at a path, in place of what was there. */
  folder(path: string): void {
    this.files.delete(path);
    this.written.delete(path);
    this.folders.add(path);
  }

  has(path: string): boolean {
    return this.files.has(path) || this.folders.has(path) || this.links.has(path);
  }

  remove(): Promise<Result<void, FileFailure>> {
    throw new Error('unused: cleanup never removes recursively');
  }

  async entryKind(_root: string, path: string): Promise<Result<EntryKind, FileFailure>> {
    const failure = this.failKind.get(path);
    if (failure) return Fail(failure);
    if (this.links.has(path)) return Ok('link');
    if (this.files.has(path)) return Ok('file');
    if (this.folders.has(path)) return Ok('other');
    return Fail(new FileNotFoundFailure(path));
  }

  async read(_root: string, path: string): Promise<Result<FileContent, FileFailure>> {
    const failure = this.failRead.get(path);
    if (failure) return Fail(failure);
    const text = this.written.get(path) ?? '';
    return Ok(
      this.binary.has(path)
        ? { kind: 'binary', size: 1 }
        : { kind: 'text', text, size: text.length },
    );
  }

  async unlink(_root: string, path: string): Promise<Result<void, FileFailure>> {
    const failure = this.failUnlink.get(path);
    if (failure) return Fail(failure);
    this.files.delete(path);
    this.links.delete(path);
    this.written.delete(path);
    this.removed.push(path);
    return Ok(undefined);
  }

  async removeEmptyFolder(_root: string, path: string): Promise<Result<boolean, FileFailure>> {
    const inside = [...this.files, ...this.folders, ...this.links].some((one) =>
      one.startsWith(`${path}/`),
    );
    if (inside || !this.folders.has(path)) return Ok(false);
    this.folders.delete(path);
    this.removedFolders.push(path);
    return Ok(true);
  }

  list(): Promise<Result<Listing, FileFailure>> {
    throw new Error('unused');
  }
  resolve(): Promise<Result<string, FileFailure>> {
    throw new Error('unused');
  }
  openRaw(): Promise<Result<RawFile, FileFailure>> {
    throw new Error('unused');
  }
  move(): Promise<Result<void, FileChangeFailure>> {
    throw new Error('unused');
  }
  find(): Promise<Result<Paths, FileFailure>> {
    throw new Error('unused');
  }
  changedSince(): Promise<Result<Paths, FileFailure>> {
    throw new Error('unused');
  }
}

function setup(
  options: {
    skills?: Skill[];
    agentTypes?: AgentType[];
    floor?: Floor;
    files?: FakeFiles;
    /** Whether the floor asked for its library in the project; the sync tests below mostly do. */
    inProject?: boolean;
  } = {},
) {
  const floor = options.floor ?? aFloor();
  const floors = new InMemoryRepository<Floor>([
    options.inProject === false ? floor : { ...floor, libraryInProject: true },
  ]);
  const agentTypes = new InMemoryRepository<AgentType>(options.agentTypes ?? []);
  const manifest = new InMemoryRepository<MaterializedSet>();
  const files = options.files ?? new FakeFiles();
  const skills = skillsOf(options.skills ?? []);
  const events = new RecordingEvents();
  const sync = new HarnessFolderSync(
    floors,
    agentTypes,
    skills,
    files,
    manifest,
    SETTINGS,
    models.builtInHarnesses,
    models.floorLibrary,
    models.agentTypeRules,
    models.folderAgentTypeFormat,
    models.materializedIds,
    events,
  );
  return { sync, floors, agentTypes, manifest, files, events };
}

/** The notices the cleanup posted. */
const cleaned = (built: ReturnType<typeof setup>) =>
  built.events.ofType('notice').map((event) => event.notice);

describe('HarnessFolderSync', () => {
  it('writes the floor’s skills and agents into Claude Code’s .claude folder', async () => {
    // Arrange
    const { sync, files, manifest } = setup({
      skills: [aSkill()],
      agentTypes: [anAgentType({ id: 'software-engineer', harnessId: 'claude-code' })],
    });

    // Act
    const [, failure] = await sync.sync('floor-1', { id: 'claude-code' });

    // Assert
    const [record] = await manifest.get('floor-1:.claude');
    expect({
      failure,
      skill: files.written.get('.claude/skills/review/SKILL.md'),
      agent: files.written.get('.claude/agents/software-engineer.md'),
      kept: record?.paths,
    }).toEqual({
      failure: undefined,
      skill: '---\nname: review\ndescription: Reviews a change\n---\nRead the diff.\n',
      agent:
        '---\nname: software-engineer\ndescription: Builds things\n---\n\nWrite tests first.\n',
      kept: ['.claude/skills/review/SKILL.md', '.claude/agents/software-engineer.md'],
    });
  });

  it('uses the cross-harness .agents folder and writes only that harness’s agent types', async () => {
    // Arrange
    const { sync, files } = setup({
      skills: [aSkill()],
      agentTypes: [
        anAgentType({ id: 'gem', harnessId: 'gemini-cli' }),
        anAgentType({ id: 'claude-one', harnessId: 'claude-code' }),
      ],
    });

    // Act
    await sync.sync('floor-1', { id: 'gemini-cli' });

    // Assert
    expect({
      skill: files.written.has('.agents/skills/review/SKILL.md'),
      gem: files.written.has('.agents/agents/gem.md'),
      claudeOne: files.written.has('.agents/agents/claude-one.md'),
    }).toEqual({ skill: true, gem: true, claudeOne: false });
  });

  it('writes the other files a skill’s folder keeps, and does not double a trailing newline', async () => {
    // Arrange
    const { sync, files } = setup({
      skills: [
        aSkill({
          text: '---\nname: review\ndescription: Reviews\n---\nRead.\n',
          files: [{ path: 'run.sh', text: 'ls' }],
        }),
      ],
    });

    // Act
    await sync.sync('floor-1', { id: 'claude-code' });

    // Assert
    expect({
      skill: files.written.get('.claude/skills/review/SKILL.md'),
      file: files.written.get('.claude/skills/review/run.sh'),
    }).toEqual({ skill: '---\nname: review\ndescription: Reviews\n---\nRead.\n', file: 'ls' });
  });

  it('leaves out a skill the floor removed, an agent type not on the floor and one a task proposed', async () => {
    // Arrange
    const floor = aFloor({ hiddenSkills: ['gone'], hiddenTypes: ['hidden'] });
    const { sync, files } = setup({
      floor,
      skills: [aSkill(), aSkill({ id: 'gone' })],
      agentTypes: [
        anAgentType({ id: 'here', harnessId: 'claude-code' }),
        anAgentType({ id: 'hidden', harnessId: 'claude-code' }),
        anAgentType({ id: 'temp', harnessId: 'claude-code', temporary: true }),
        anAgentType({ id: 'floor-director', harnessId: 'claude-code', hidden: true }),
        anAgentType({
          id: 'proposed',
          harnessId: 'claude-code',
          proposal: { taskId: 'task-1', taskTitle: 'Grow' },
        }),
      ],
    });

    // Act
    await sync.sync('floor-1', { id: 'claude-code' });

    // Assert
    expect({
      review: files.written.has('.claude/skills/review/SKILL.md'),
      gone: files.written.has('.claude/skills/gone/SKILL.md'),
      here: files.written.has('.claude/agents/here.md'),
      hidden: files.written.has('.claude/agents/hidden.md'),
      temp: files.written.has('.claude/agents/temp.md'),
      director: files.written.has('.claude/agents/floor-director.md'),
      proposed: files.written.has('.claude/agents/proposed.md'),
    }).toEqual({
      review: true,
      gone: false,
      here: true,
      hidden: false,
      temp: false,
      director: false,
      proposed: false,
    });
  });

  it('writes a type on any harness into the office harness’s folder only', async () => {
    // Arrange
    const { harnessId: _harness, ...anyHarness } = anAgentType({ id: 'any' });
    const { sync, files } = setup({ agentTypes: [anyHarness] });

    // Act
    await sync.sync('floor-1', { id: 'claude-code' });
    await sync.sync('floor-1', { id: 'gemini-cli' });

    // Assert
    expect({
      office: files.written.has('.claude/agents/any.md'),
      other: [...files.written.keys()].some((path) => path.startsWith('.agents/agents/')),
    }).toEqual({ office: true, other: false });
  });

  it('overwrites its earlier files and prunes the ones no longer in the library', async () => {
    // Arrange
    const files = new FakeFiles();
    const first = setup({ files, skills: [aSkill(), aSkill({ id: 'plan' })] });
    await first.sync.sync('floor-1', { id: 'claude-code' });
    // The second run shares the folder and manifest, with plan dropped and review changed.
    const second = new HarnessFolderSync(
      first.floors,
      first.agentTypes,
      skillsOf([aSkill({ text: '---\nname: review\ndescription: Reviews\n---\nNew.\n' })]),
      files,
      first.manifest,
      SETTINGS,
      models.builtInHarnesses,
      models.floorLibrary,
      models.agentTypeRules,
      models.folderAgentTypeFormat,
      models.materializedIds,
      first.events,
    );

    // Act
    await second.sync('floor-1', { id: 'claude-code' });

    // Assert
    const [record] = await first.manifest.get('floor-1:.claude');
    expect({
      review: files.written.get('.claude/skills/review/SKILL.md'),
      removed: files.removed,
      kept: record?.paths,
    }).toEqual({
      review: '---\nname: review\ndescription: Reviews\n---\nNew.\n',
      removed: ['.claude/skills/plan/SKILL.md'],
      kept: ['.claude/skills/review/SKILL.md'],
    });
  });

  it('leaves a file the folder already had alone, and never takes it for its own', async () => {
    // Arrange
    const files = new FakeFiles();
    await files.create('/work', '.claude/skills/review/SKILL.md', 'file');
    await files.write('/work', '.claude/skills/review/SKILL.md', 'Mine.');
    const first = setup({ files, skills: [aSkill(), aSkill({ id: 'plan' })] });
    const [, failure] = await first.sync.sync('floor-1', { id: 'claude-code' });
    const [afterFirst] = await first.manifest.get('floor-1:.claude');
    // A later run without the review skill must not remove the folder's own file either.
    const second = new HarnessFolderSync(
      first.floors,
      first.agentTypes,
      skillsOf([]),
      files,
      first.manifest,
      SETTINGS,
      models.builtInHarnesses,
      models.floorLibrary,
      models.agentTypeRules,
      models.folderAgentTypeFormat,
      models.materializedIds,
      first.events,
    );

    // Act
    await second.sync('floor-1', { id: 'claude-code' });

    // Assert
    expect({
      failure,
      kept: afterFirst?.paths,
      review: files.written.get('.claude/skills/review/SKILL.md'),
      removed: files.removed,
    }).toEqual({
      failure: undefined,
      kept: ['.claude/skills/plan/SKILL.md'],
      review: 'Mine.',
      removed: ['.claude/skills/plan/SKILL.md'],
    });
  });

  it('fails when the floor is gone', async () => {
    // Arrange
    const { sync } = setup();

    // Act
    const [, failure] = await sync.sync('nope', { id: 'claude-code' });

    // Assert
    expect(failure?.name).toBe('FloorNotFoundFailure');
  });

  it('passes on a failure reading the floor, the agent types, or the record', async () => {
    // Arrange
    const storage = new StorageFailure(new Error('disk'));
    const onFloor = setup();
    onFloor.floors.failOn('get', storage);
    const onTypes = setup();
    onTypes.agentTypes.failOn('list', storage);
    const onRecord = setup();
    onRecord.manifest.failOn('get', storage);

    // Act
    const [, floorFailure] = await onFloor.sync.sync('floor-1', { id: 'claude-code' });
    const [, typesFailure] = await onTypes.sync.sync('floor-1', { id: 'claude-code' });
    const [, recordFailure] = await onRecord.sync.sync('floor-1', { id: 'claude-code' });

    // Assert
    expect([floorFailure, typesFailure, recordFailure].map((one) => one === storage)).toEqual([
      true,
      true,
      true,
    ]);
  });

  it('passes on a failure writing a folder, a file, or saving the record', async () => {
    // Arrange
    const storage = new StorageFailure(new Error('disk'));

    const folderFail = new FakeFiles();
    folderFail.failCreate = { path: '.claude', failure: new InvalidPathFailure('.claude') };
    const [, folderFailure] = await setup({ skills: [aSkill()], files: folderFail }).sync.sync(
      'floor-1',
      {
        id: 'claude-code',
      },
    );

    const fileFail = new FakeFiles();
    fileFail.failCreate = {
      path: '.claude/skills/review/SKILL.md',
      failure: new InvalidPathFailure('x'),
    };
    const [, fileFailure] = await setup({ skills: [aSkill()], files: fileFail }).sync.sync(
      'floor-1',
      {
        id: 'claude-code',
      },
    );

    const writeFail = new FakeFiles();
    writeFail.failWrite = {
      path: '.claude/skills/review/SKILL.md',
      failure: new InvalidPathFailure('x'),
    };
    const [, writeFailure] = await setup({ skills: [aSkill()], files: writeFail }).sync.sync(
      'floor-1',
      {
        id: 'claude-code',
      },
    );

    const saving = setup({ skills: [aSkill()] });
    saving.manifest.failOn('save', storage);
    const [, saveFailure] = await saving.sync.sync('floor-1', { id: 'claude-code' });

    // Assert
    expect([
      folderFailure?.name,
      fileFailure?.name,
      writeFailure?.name,
      saveFailure === storage,
    ]).toEqual(['InvalidPathFailure', 'InvalidPathFailure', 'InvalidPathFailure', true]);
  });

  describe('on a floor that did not ask for its library in the project', () => {
    it('writes nothing into the folder', async () => {
      // Arrange
      const { sync, files, manifest } = setup({
        inProject: false,
        skills: [aSkill()],
        agentTypes: [anAgentType({ id: 'software-engineer', harnessId: 'claude-code' })],
      });

      // Act
      const [, failure] = await sync.sync('floor-1', { id: 'claude-code' });

      // Assert
      expect({ failure, written: [...files.written.keys()], records: manifest.all() }).toEqual({
        failure: undefined,
        written: [],
        records: [],
      });
    });

    /** The floor wrote its library into the project, and later switched it off. */
    async function writtenThenOff(skills: Skill[], files = new FakeFiles()) {
      const built = setup({ skills, files });
      await built.sync.sync('floor-1', { id: 'claude-code' });
      await built.floors.save(aFloor());
      return built;
    }

    it('removes only what an earlier sync wrote, in every harness home, keeps the user’s files and other floors, and tells the user once', async () => {
      // Arrange
      const files = new FakeFiles();
      await files.create('/work', '.claude/skills/mine/SKILL.md', 'file');
      await files.write('/work', '.claude/skills/mine/SKILL.md', 'Mine.');
      const built = setup({ files, skills: [aSkill()] });
      await built.sync.sync('floor-1', { id: 'claude-code' });
      await built.sync.sync('floor-1', { id: 'gemini-cli' });
      await built.manifest.save({
        id: 'floor-10:.claude',
        paths: ['.claude/skills/other/SKILL.md'],
      });
      await built.floors.save(aFloor());

      // Act
      const [, failure] = await built.sync.sync('floor-1', { id: 'claude-code' });
      const [, again] = await built.sync.sync('floor-1', { id: 'claude-code' });

      // Assert
      expect({
        failure,
        again,
        removed: files.removed,
        mine: files.written.get('.claude/skills/mine/SKILL.md'),
        records: built.manifest.all(),
        notices: cleaned(built),
      }).toEqual({
        failure: undefined,
        again: undefined,
        removed: ['.claude/skills/review/SKILL.md', '.agents/skills/review/SKILL.md'],
        mine: 'Mine.',
        records: [
          { id: 'floor-1:.claude', paths: [] },
          { id: 'floor-1:.agents', paths: [] },
          { id: 'floor-10:.claude', paths: ['.claude/skills/other/SKILL.md'] },
        ],
        notices: [
          {
            kind: 'libraryCleaned',
            floorId: 'floor-1',
            floorName: 'orders-api',
            removed: 2,
            kept: 0,
          },
        ],
      });
    });

    it('keeps a file the user changed and forgets it, removing those still as the office wrote them', async () => {
      // Arrange
      const files = new FakeFiles();
      const built = await writtenThenOff([aSkill(), aSkill({ id: 'plan' })], files);
      await files.write('/work', '.claude/skills/review/SKILL.md', 'My own review.');

      // Act
      await built.sync.sync('floor-1', { id: 'claude-code' });

      // Assert
      expect({
        removed: files.removed,
        review: files.written.get('.claude/skills/review/SKILL.md'),
        records: built.manifest.all(),
        notices: cleaned(built),
      }).toEqual({
        removed: ['.claude/skills/plan/SKILL.md'],
        review: 'My own review.',
        records: [{ id: 'floor-1:.claude', paths: [] }],
        notices: [
          {
            kind: 'libraryCleaned',
            floorId: 'floor-1',
            floorName: 'orders-api',
            removed: 1,
            kept: 1,
          },
        ],
      });
    });

    it('on a record from before hashes, compares with what the office would write now, and keeps what it cannot render', async () => {
      // Arrange
      const qa = anAgentType({ id: 'qa', harnessId: 'claude-code' });
      const files = new FakeFiles();
      const write = async (path: string, text: string) => {
        await files.create('/work', path, 'file');
        await files.write('/work', path, text);
      };
      const skill = aSkill({ files: [{ path: 'run.sh', text: 'ls' }] });
      await write('.claude/skills/review/SKILL.md', `${skill.text}\n`);
      await write('.claude/skills/review/run.sh', 'ls -la');
      await write('.claude/skills/review/logo.png', '');
      await write('.claude/agents/qa.md', models.folderAgentTypeFormat.agentTypeToMarkdown(qa));
      await write('.claude/skills/gone/SKILL.md', 'Whatever it was.');
      files.binary.add('.claude/skills/review/logo.png');
      const paths = [
        '.claude/skills/review/SKILL.md',
        '.claude/skills/review/run.sh',
        '.claude/skills/review/logo.png',
        '.claude/agents/qa.md',
        '.claude/skills/gone/SKILL.md',
      ];
      const built = setup({
        inProject: false,
        files,
        skills: [{ ...skill, files: [...(skill.files ?? []), { path: 'logo.png', text: '' }] }],
        agentTypes: [qa],
      });
      await built.manifest.save({ id: 'floor-1:.claude', paths });

      // Act
      await built.sync.sync('floor-1', { id: 'claude-code' });

      // Assert
      expect({ removed: files.removed, notices: cleaned(built) }).toEqual({
        removed: ['.claude/skills/review/SKILL.md', '.claude/agents/qa.md'],
        notices: [
          {
            kind: 'libraryCleaned',
            floorId: 'floor-1',
            floorName: 'orders-api',
            removed: 2,
            kept: 3,
          },
        ],
      });
    });

    it('keeps an old-record file when the agent types cannot be read to render it', async () => {
      // Arrange
      const qa = anAgentType({ id: 'qa', harnessId: 'claude-code' });
      const files = new FakeFiles();
      await files.create('/work', '.claude/agents/qa.md', 'file');
      await files.write(
        '/work',
        '.claude/agents/qa.md',
        models.folderAgentTypeFormat.agentTypeToMarkdown(qa),
      );
      const built = setup({ inProject: false, files, agentTypes: [qa] });
      await built.manifest.save({ id: 'floor-1:.claude', paths: ['.claude/agents/qa.md'] });
      built.agentTypes.failOn('list', new StorageFailure(new Error('disk')));

      // Act
      await built.sync.sync('floor-1', { id: 'claude-code' });

      // Assert
      expect({ removed: files.removed, qa: files.has('.claude/agents/qa.md') }).toEqual({
        removed: [],
        qa: true,
      });
    });

    it('removes a link by itself, and skips a folder put where a file was', async () => {
      // Arrange
      const files = new FakeFiles();
      const built = await writtenThenOff([aSkill(), aSkill({ id: 'plan' })], files);
      files.link('.claude/skills/review/SKILL.md');
      files.folder('.claude/skills/plan/SKILL.md');

      // Act
      await built.sync.sync('floor-1', { id: 'claude-code' });

      // Assert
      expect({
        removed: files.removed,
        folder: files.has('.claude/skills/plan/SKILL.md'),
        records: built.manifest.all(),
        notices: cleaned(built),
      }).toEqual({
        removed: ['.claude/skills/review/SKILL.md'],
        folder: true,
        records: [{ id: 'floor-1:.claude', paths: [] }],
        notices: [
          {
            kind: 'libraryCleaned',
            floorId: 'floor-1',
            floorName: 'orders-api',
            removed: 1,
            kept: 1,
          },
        ],
      });
    });

    it('keeps in the record the paths whose removal failed, and forgets those already gone', async () => {
      // Arrange
      const files = new FakeFiles();
      const built = await writtenThenOff(
        ['a', 'b', 'c', 'd', 'e'].map((id) => aSkill({ id })),
        files,
      );
      const path = (id: string) => `.claude/skills/${id}/SKILL.md`;
      const [before] = await built.manifest.get('floor-1:.claude');
      files.failKind.set(path('a'), new FileNotReadableFailure(path('a')));
      files.failRead.set(path('b'), new FileNotReadableFailure(path('b')));
      files.failUnlink.set(path('c'), new FileNotReadableFailure(path('c')));
      files.failRead.set(path('d'), new FileNotFoundFailure(path('d')));
      files.failUnlink.set(path('e'), new FileNotFoundFailure(path('e')));

      // Act
      await built.sync.sync('floor-1', { id: 'claude-code' });

      // Assert
      const [record] = await built.manifest.get('floor-1:.claude');
      expect({ record, notices: cleaned(built) }).toEqual({
        record: {
          id: 'floor-1:.claude',
          paths: [path('a'), path('b'), path('c')],
          hashes: {
            [path('a')]: before?.hashes?.[path('a')],
            [path('b')]: before?.hashes?.[path('b')],
            [path('c')]: before?.hashes?.[path('c')],
          },
        },
        notices: [],
      });
    });

    it('keeps a path of a record from before hashes whose removal failed, still without a hash', async () => {
      // Arrange
      const files = new FakeFiles();
      const path = '.claude/agents/qa.md';
      files.failKind.set(path, new FileNotReadableFailure(path));
      const built = setup({ inProject: false, files });
      await built.manifest.save({ id: 'floor-1:.claude', paths: [path] });

      // Act
      await built.sync.sync('floor-1', { id: 'claude-code' });

      // Assert
      expect(built.manifest.all()).toEqual([{ id: 'floor-1:.claude', paths: [path] }]);
    });

    it('removes the folders the cleanup left empty below the harness folder, never that folder, and keeps one with the user’s file', async () => {
      // Arrange
      const emptied = await writtenThenOff([aSkill()]);
      const files = new FakeFiles();
      await files.create('/work', '.claude', 'folder');
      await files.create('/work', '.claude/settings.json', 'file');
      const shared = await writtenThenOff([aSkill()], files);

      // Act
      await emptied.sync.sync('floor-1', { id: 'claude-code' });
      await shared.sync.sync('floor-1', { id: 'claude-code' });

      // Assert
      expect({
        emptied: emptied.files.removedFolders,
        shared: files.removedFolders,
      }).toEqual({
        // .claude may have been there before the office: it stays, even empty.
        emptied: ['.claude/skills/review', '.claude/skills'],
        shared: ['.claude/skills/review', '.claude/skills'],
      });
    });
  });

  describe('pruning on a floor with its library in the project', () => {
    it('keeps a file the user changed when its skill leaves the library, and tells the user', async () => {
      // Arrange
      const files = new FakeFiles();
      const first = setup({ files, skills: [aSkill(), aSkill({ id: 'plan' })] });
      await first.sync.sync('floor-1', { id: 'claude-code' });
      await files.write('/work', '.claude/skills/plan/SKILL.md', 'My plan.');
      const second = new HarnessFolderSync(
        first.floors,
        first.agentTypes,
        skillsOf([aSkill()]),
        files,
        first.manifest,
        SETTINGS,
        models.builtInHarnesses,
        models.floorLibrary,
        models.agentTypeRules,
        models.folderAgentTypeFormat,
        models.materializedIds,
        first.events,
      );

      // Act
      await second.sync('floor-1', { id: 'claude-code' });

      // Assert
      const [record] = await first.manifest.get('floor-1:.claude');
      expect({
        plan: files.written.get('.claude/skills/plan/SKILL.md'),
        paths: record?.paths,
        notices: cleaned(first),
      }).toEqual({
        plan: 'My plan.',
        paths: ['.claude/skills/review/SKILL.md'],
        notices: [
          {
            kind: 'libraryCleaned',
            floorId: 'floor-1',
            floorName: 'orders-api',
            removed: 0,
            kept: 1,
          },
        ],
      });
    });
  });

  describe('writing over its own files on a floor with its library in the project', () => {
    const REVIEW = '.claude/skills/review/SKILL.md';
    const PLAN = '.claude/skills/plan/SKILL.md';
    const CHANGED = '---\nname: review\ndescription: Reviews\n---\nNew.\n';

    /** A later sync over the same folder and record, with the review skill changed in the library. */
    const resync = (first: ReturnType<typeof setup>, files: FakeFiles) =>
      new HarnessFolderSync(
        first.floors,
        first.agentTypes,
        skillsOf([aSkill({ text: CHANGED }), aSkill({ id: 'plan' })]),
        files,
        first.manifest,
        SETTINGS,
        models.builtInHarnesses,
        models.floorLibrary,
        models.agentTypeRules,
        models.folderAgentTypeFormat,
        models.materializedIds,
        first.events,
      );

    it('keeps a file the user changed since it wrote it, forgets it and tells the user', async () => {
      // Arrange
      const files = new FakeFiles();
      const first = setup({ files, skills: [aSkill(), aSkill({ id: 'plan' })] });
      await first.sync.sync('floor-1', { id: 'claude-code' });
      await files.write('/work', REVIEW, 'My own review.');

      // Act
      const [, failure] = await resync(first, files).sync('floor-1', { id: 'claude-code' });

      // Assert
      const [record] = await first.manifest.get('floor-1:.claude');
      expect({
        failure,
        review: files.written.get(REVIEW),
        paths: record?.paths,
        hashes: Object.keys(record?.hashes ?? {}),
        notices: cleaned(first),
      }).toEqual({
        failure: undefined,
        review: 'My own review.',
        paths: [PLAN],
        hashes: [PLAN],
        notices: [
          {
            kind: 'libraryCleaned',
            floorId: 'floor-1',
            floorName: 'orders-api',
            removed: 0,
            kept: 1,
          },
        ],
      });
    });

    it('keeps a file that is no longer text, and passes on a failure reading one', async () => {
      // Arrange
      const files = new FakeFiles();
      const first = setup({ files, skills: [aSkill(), aSkill({ id: 'plan' })] });
      await first.sync.sync('floor-1', { id: 'claude-code' });
      files.binary.add(REVIEW);
      const unreadable = new FakeFiles();
      const other = setup({ files: unreadable, skills: [aSkill()] });
      await other.sync.sync('floor-1', { id: 'claude-code' });
      unreadable.failRead.set(REVIEW, new FileNotReadableFailure(REVIEW));

      // Act
      await resync(first, files).sync('floor-1', { id: 'claude-code' });
      const [, failure] = await other.sync.sync('floor-1', { id: 'claude-code' });

      // Assert
      const [record] = await first.manifest.get('floor-1:.claude');
      expect({ paths: record?.paths, failure }).toEqual({
        paths: [PLAN],
        failure: new FileNotReadableFailure(REVIEW),
      });
    });

    it('on a record from before hashes, writes over a file as it would write it now and keeps any other', async () => {
      // Arrange
      const files = new FakeFiles();
      const built = setup({ files, skills: [aSkill(), aSkill({ id: 'plan' })] });
      for (const [path, text] of [
        [REVIEW, `${aSkill().text}\n`],
        [PLAN, 'A plan, from an office that wrote it differently or from the user.'],
      ] as const) {
        await files.create('/work', path, 'file');
        await files.write('/work', path, text);
      }
      await built.manifest.save({ id: 'floor-1:.claude', paths: [REVIEW, PLAN] });

      // Act
      await built.sync.sync('floor-1', { id: 'claude-code' });

      // Assert
      const [record] = await built.manifest.get('floor-1:.claude');
      expect({
        plan: files.written.get(PLAN),
        paths: record?.paths,
        hashes: Object.keys(record?.hashes ?? {}),
        kept: cleaned(built).map((notice) => 'kept' in notice && notice.kept),
      }).toEqual({
        plan: 'A plan, from an office that wrote it differently or from the user.',
        paths: [REVIEW],
        hashes: [REVIEW],
        kept: [1],
      });
    });
  });

  describe('on a floor that did not ask for its library in the project, failing', () => {
    it('passes on a failure reading or saving the record', async () => {
      // Arrange
      const storage = new StorageFailure(new Error('disk'));
      const reading = setup({ inProject: false });
      reading.manifest.failOn('list', storage);
      const saving = setup({ inProject: false });
      await saving.manifest.save({ id: 'floor-1:.claude', paths: ['.claude/agents/qa.md'] });
      saving.manifest.failOn('save', storage);

      // Act
      const [, readFailure] = await reading.sync.sync('floor-1', { id: 'claude-code' });
      const [, saveFailure] = await saving.sync.sync('floor-1', { id: 'claude-code' });

      // Assert
      expect([readFailure === storage, saveFailure === storage]).toEqual([true, true]);
    });
  });
});
