import { Fail, mock, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { aFloor, anAgentType } from '../../../../test/builders';
import { InMemoryRepository } from '../../../../test/InMemoryRepository';
import { TestModels } from '../../../../test/TestModels';
import type { AgentType } from '../../models/AgentType';
import { FileExistsFailure } from '../../models/FileExistsFailure';
import type { FileContent, Listing } from '../../models/Files';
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

/** A workspace held in memory, mirroring the port: a folder or file already there refuses a fresh one. */
class FakeFiles implements WorkspaceFiles {
  readonly written = new Map<string, string>();
  readonly removed: string[] = [];
  private readonly files = new Set<string>();
  private readonly folders = new Set<string>();
  failCreate?: { readonly path: string; readonly failure: FileChangeFailure };
  failWrite?: { readonly path: string; readonly failure: FileFailure };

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

  async remove(_root: string, path: string): Promise<Result<void, FileFailure>> {
    this.files.delete(path);
    this.folders.delete(path);
    this.written.delete(path);
    this.removed.push(path);
    return Ok(undefined);
  }

  list(): Promise<Result<Listing, FileFailure>> {
    throw new Error('unused');
  }
  read(): Promise<Result<FileContent, FileFailure>> {
    throw new Error('unused');
  }
  resolve(): Promise<Result<string, FileFailure>> {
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
  );
  return { sync, floors, agentTypes, manifest, files };
}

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

  it('leaves out a skill the floor removed and an agent type not on the floor', async () => {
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
    }).toEqual({
      review: true,
      gone: false,
      here: true,
      hidden: false,
      temp: false,
      director: false,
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

    it('removes only what an earlier sync wrote, in every harness home, and keeps the user’s files and other floors', async () => {
      // Arrange
      const files = new FakeFiles();
      await files.create('/work', '.claude/skills/mine/SKILL.md', 'file');
      await files.write('/work', '.claude/skills/mine/SKILL.md', 'Mine.');
      const { sync, manifest } = setup({ inProject: false, files });
      await manifest.save({ id: 'floor-1:.claude', paths: ['.claude/skills/review/SKILL.md'] });
      await manifest.save({ id: 'floor-1:.agents', paths: ['.agents/agents/qa.md'] });
      await manifest.save({ id: 'floor-10:.claude', paths: ['.claude/skills/other/SKILL.md'] });

      // Act
      const [, failure] = await sync.sync('floor-1', { id: 'claude-code' });
      const [, again] = await sync.sync('floor-1', { id: 'claude-code' });

      // Assert
      expect({
        failure,
        again,
        removed: files.removed,
        mine: files.written.get('.claude/skills/mine/SKILL.md'),
        records: manifest.all(),
      }).toEqual({
        failure: undefined,
        again: undefined,
        removed: ['.claude/skills/review/SKILL.md', '.agents/agents/qa.md'],
        mine: 'Mine.',
        records: [
          { id: 'floor-1:.claude', paths: [] },
          { id: 'floor-1:.agents', paths: [] },
          { id: 'floor-10:.claude', paths: ['.claude/skills/other/SKILL.md'] },
        ],
      });
    });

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
