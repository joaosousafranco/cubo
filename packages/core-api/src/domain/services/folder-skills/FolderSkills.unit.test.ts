import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { aFloor } from '../../../../test/builders';
import { InMemoryRepository } from '../../../../test/InMemoryRepository';
import { TestModels } from '../../../../test/TestModels';
import { NodeWorkspaceFiles } from '../../../adapters/node-workspace-files/NodeWorkspaceFiles';
import type { Floor } from '../../models/Floor';
import { FloorNotFoundFailure } from '../../models/FloorNotFoundFailure';
import type { MaterializedSet } from '../../models/MaterializedSet';
import { StorageFailure } from '../../models/StorageFailure';
import { FolderSkills } from './FolderSkills';

const models = new TestModels();

const manifest = (id: string, extra = '') =>
  `---\r\nname: ${id}\r\ndescription: Does ${id}${extra}\r\n---\r\nBody.\r\n`;

describe('FolderSkills', () => {
  let folder: string;

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'xpo-folder-skills-'));
  });

  afterEach(async () => {
    await rm(folder, { recursive: true, force: true });
  });

  async function write(path: string, text: string) {
    await mkdir(join(folder, path, '..'), { recursive: true });
    await writeFile(join(folder, path), text);
  }

  const skillsOf = (floors: Floor[]) =>
    new FolderSkills(
      new InMemoryRepository<Floor>(floors),
      new NodeWorkspaceFiles(models.files),
      new InMemoryRepository<MaterializedSet>(),
      models.folderAgentTypeFormat,
      models.skillFiles,
    );

  const skillsWith = (floors: Floor[], sets: MaterializedSet[]) =>
    new FolderSkills(
      new InMemoryRepository<Floor>(floors),
      new NodeWorkspaceFiles(models.files),
      new InMemoryRepository<MaterializedSet>(sets),
      models.folderAgentTypeFormat,
      models.skillFiles,
    );

  it('lists the skills the folder keeps, by id, the first of a name winning, and passes over what is not one', async () => {
    // Arrange
    await write('.claude/skills/review/SKILL.md', manifest('review', '\r\nuser-invocable: true'));
    await write('.agents/skills/review/SKILL.md', manifest('review', ' twice'));
    await write('.agents/skills/plan/SKILL.md', manifest('plan'));
    await write('.agents/skills/broken/SKILL.md', 'No frontmatter.');
    await write('.agents/skills/empty/README.md', 'Nothing here.');
    await write('.agents/skills/binary/SKILL.md', '\u0000\u0001\u0002');
    await write('.agents/skills/loose.md', manifest('loose'));

    // Act
    const [skills] = await skillsOf([aFloor({ path: folder })]).list('floor-1');

    // Assert
    expect(skills).toEqual([
      {
        id: 'plan',
        description: 'Does plan',
        userInvocable: false,
        text: manifest('plan').replace(/\r\n/g, '\n').trim(),
        path: '.agents/skills/plan/SKILL.md',
      },
      {
        id: 'review',
        description: 'Does review',
        userInvocable: true,
        text: manifest('review', '\r\nuser-invocable: true').replace(/\r\n/g, '\n').trim(),
        path: '.claude/skills/review/SKILL.md',
      },
    ]);
  });

  it('leaves out the skills the office itself wrote into the folder, keeping the ones the user put there', async () => {
    // Arrange
    await write('.claude/skills/deploy/SKILL.md', manifest('deploy'));
    await write('.agents/skills/plan/SKILL.md', manifest('plan'));
    const sets: MaterializedSet[] = [
      { id: 'floor-1:.claude', paths: ['.claude/skills/deploy/SKILL.md'] },
      { id: 'floor-2:.claude', paths: ['.agents/skills/plan/SKILL.md'] },
    ];

    // Act
    const [skills] = await skillsWith([aFloor({ path: folder })], sets).list('floor-1');

    // Assert
    expect(skills?.map((skill) => skill.id)).toEqual(['plan']);
  });

  it('still lists the folder’s skills when the record of what the office wrote cannot be read', async () => {
    // Arrange
    await write('.agents/skills/plan/SKILL.md', manifest('plan'));
    const records = new InMemoryRepository<MaterializedSet>();
    records.failOn('list', new StorageFailure('disk'));
    const folderSkills = new FolderSkills(
      new InMemoryRepository<Floor>([aFloor({ path: folder })]),
      new NodeWorkspaceFiles(models.files),
      records,
      models.folderAgentTypeFormat,
      models.skillFiles,
    );

    // Act
    const [skills] = await folderSkills.list('floor-1');

    // Assert
    expect(skills?.map((skill) => skill.id)).toEqual(['plan']);
  });

  it('finds nothing in a folder without skills', async () => {
    // Act
    const [skills] = await skillsOf([aFloor({ path: folder })]).list('floor-1');

    // Assert
    expect(skills).toEqual([]);
  });

  it('refuses a floor that is not there, or floors it cannot read', async () => {
    // Arrange
    const unreadable = new InMemoryRepository<Floor>([aFloor()]);
    unreadable.failOn('get', new StorageFailure('disk'));

    // Act
    const [, missing] = await skillsOf([]).list('nope');
    const [, broken] = await new FolderSkills(
      unreadable,
      new NodeWorkspaceFiles(models.files),
      new InMemoryRepository<MaterializedSet>(),
      models.folderAgentTypeFormat,
      models.skillFiles,
    ).list('floor-1');

    // Assert
    expect({ missing, broken }).toEqual({
      missing: new FloorNotFoundFailure('nope'),
      broken: new StorageFailure('disk'),
    });
  });

  describe('agent types', () => {
    const agent = (name: string, extra = '') =>
      `---\nname: ${name}\ndescription: ${name} agent${extra}\n---\nBe ${name}.\n`;

    it('lists the agents the folder defines, the first of a name winning, and passes over what is not one', async () => {
      // Arrange
      await write('.claude/agents/reviewer.md', agent('reviewer', '\nmodel: opus'));
      await write('.agents/agents/reviewer.md', agent('reviewer', ' twice'));
      await write('.agents/agents/tester.md', agent('tester'));
      await write('.agents/agents/notes.txt', agent('notes'));
      await write('.agents/agents/broken.md', 'No frontmatter.');
      await write('.agents/agents/binary.md', '\u0000\u0001\u0002');
      await write('.agents/agents/folder.md/inside.md', agent('inside'));

      // Act
      const [types] = await skillsOf([aFloor({ path: folder })]).agentTypes('floor-1');

      // Assert
      expect(types).toEqual([
        {
          id: 'reviewer',
          description: 'reviewer agent',
          model: 'opus',
          instructions: 'Be reviewer.',
          path: '.claude/agents/reviewer.md',
        },
        {
          id: 'tester',
          description: 'tester agent',
          instructions: 'Be tester.',
          path: '.agents/agents/tester.md',
        },
      ]);
    });

    it('leaves out the agents the office itself wrote into the folder', async () => {
      // Arrange
      await write('.claude/agents/qa.md', agent('qa'));
      await write('.agents/agents/dev.md', agent('dev'));
      const sets: MaterializedSet[] = [{ id: 'floor-1:.claude', paths: ['.claude/agents/qa.md'] }];

      // Act
      const [types] = await skillsWith([aFloor({ path: folder })], sets).agentTypes('floor-1');

      // Assert
      expect(types?.map((type) => type.id)).toEqual(['dev']);
    });

    it('refuses a floor that is not there, or floors it cannot read', async () => {
      // Arrange
      const unreadable = new InMemoryRepository<Floor>([aFloor()]);
      unreadable.failOn('get', new StorageFailure('disk'));

      // Act
      const [, missing] = await skillsOf([]).agentTypes('nope');
      const [, broken] = await new FolderSkills(
        unreadable,
        new NodeWorkspaceFiles(models.files),
        new InMemoryRepository<MaterializedSet>(),
        models.folderAgentTypeFormat,
        models.skillFiles,
      ).agentTypes('floor-1');

      // Assert
      expect({ missing, broken }).toEqual({
        missing: new FloorNotFoundFailure('nope'),
        broken: new StorageFailure('disk'),
      });
    });
  });
});
