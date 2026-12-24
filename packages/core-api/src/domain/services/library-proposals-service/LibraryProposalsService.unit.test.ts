import type { LibraryProposal } from '@cubo/contract/kernel/LibraryProposals';
import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import { aFloor, anAgentType, aStaffMember, aTask } from '../../../../test/builders';
import { InMemoryRepository } from '../../../../test/InMemoryRepository';
import { TestModels } from '../../../../test/TestModels';
import { FixedClock, RecordingEvents, TEST_NOW } from '../../../../test/TestSystem';
import type { AgentManifest } from '../../models/AgentManifest';
import type { AgentType, AgentTypeInput } from '../../models/AgentType';
import { FileNotFoundFailure } from '../../models/FileNotFoundFailure';
import type { EntryKind } from '../../models/Files';
import type { Floor } from '../../models/Floor';
import { InvalidAgentTypeFailure } from '../../models/InvalidAgentTypeFailure';
import { InvalidSkillFailure } from '../../models/InvalidSkillFailure';
import type { Skill } from '../../models/Skill';
import type { StaffMember } from '../../models/StaffMember';
import { StorageFailure } from '../../models/StorageFailure';
import type { Task } from '../../models/Task';
import { TaskNotFoundFailure } from '../../models/TaskNotFoundFailure';
import type { WorkspaceFiles } from '../../ports/WorkspaceFiles';
import type { AgentTypesService } from '../agent-types-service/AgentTypesService';
import { SkillLibrary } from '../skill-library/SkillLibrary';
import type { StaffService } from '../staff-service/StaffService';
import type { TaskJournal } from '../task-journal/TaskJournal';
import type { TaskRunner } from '../task-runner/TaskRunner';
import type { TaskTerminalAccess } from '../task-terminal-access/TaskTerminalAccess';
import { LibraryProposalsService } from './LibraryProposalsService';

const models = new TestModels();
const CWD = '/work/task-1';
const STAGED = '.cubo/proposals/skills';
const skillText = (id: string) => `---\nname: ${id}\ndescription: What ${id} does.\n---\nDo ${id}.`;

const AGENT_MD = `---
title: Content writer
description: Writes posts.
run-mode: manual
skills: post-to-linkedin
may-run: false
tools: terminal, browser
---
Write posts in the maintainer's voice.`;

type Entry = { kind: EntryKind | 'folder'; text?: string; resolves?: string; binary?: boolean };

async function office(
  options: {
    entries?: Record<string, Entry>;
    tasks?: Task[];
    types?: AgentType[];
    skills?: Skill[];
    staff?: StaffMember[];
    seat?: boolean;
    listFails?: boolean;
    kindFails?: string;
    readFails?: boolean;
    leaveFails?: boolean;
    manifest?: AgentManifest;
  } = {},
) {
  const entries = new Map<string, Entry>(Object.entries(options.entries ?? {}));
  const removed: string[] = [];
  const workspace = mock<WorkspaceFiles>({
    resolve: async (_root: string, path: string) => {
      const entry = entries.get(path);
      return entry && entry.kind !== 'folder'
        ? Ok(entry.resolves ?? path)
        : Fail(new FileNotFoundFailure(path));
    },
    read: async (_root: string, path: string) => {
      if (options.readFails) return Fail(new FileNotFoundFailure(path));
      const entry = entries.get(path);
      if (!entry || entry.kind === 'folder') return Fail(new FileNotFoundFailure(path));
      return Ok(
        entry.binary
          ? { kind: 'binary' as const, size: 1 }
          : { kind: 'text' as const, text: entry.text ?? '', size: 1 },
      );
    },
    list: async (_root: string, path: string) => {
      if (options.listFails) return Fail(new FileNotFoundFailure(path));
      const inside = [...entries.entries()].filter(
        ([own]) => own.startsWith(`${path}/`) && !own.slice(path.length + 1).includes('/'),
      );
      if (!entries.has(path) && inside.length === 0) return Fail(new FileNotFoundFailure(path));
      return Ok({
        entries: inside.map(([own, entry]) => ({
          name: own.slice(path.length + 1),
          path: own,
          kind: entry.kind === 'folder' ? ('folder' as const) : ('file' as const),
        })),
        truncated: false,
      });
    },
    entryKind: async (_root: string, path: string) => {
      const entry = entries.get(path);
      if (!entry || path === options.kindFails) return Fail(new FileNotFoundFailure(path));
      return Ok(entry.kind === 'folder' ? ('other' as const) : entry.kind);
    },
    remove: async (_root: string, path: string) => {
      removed.push(path);
      return Ok(undefined);
    },
  });
  const tasks = options.tasks ?? [aTask({ id: 'task-1', title: 'Grow', agentTypeId: 'director' })];
  const journal = mock<TaskJournal>({
    get: (id: string) => tasks.find((task) => task.id === id),
    all: () => tasks,
  });
  const access = mock<TaskTerminalAccess>({
    seat: async () =>
      options.seat === false ? undefined : { floorId: 'floor-1', name: 'Ada', cwd: CWD },
  });
  const types = new InMemoryRepository<AgentType>(
    options.types ?? [anAgentType({ id: 'director', title: 'Director', builtIn: false })],
  );
  const skillRecords = new InMemoryRepository<Skill>(options.skills ?? []);
  const events = new RecordingEvents();
  const skills = new SkillLibrary(
    skillRecords,
    types,
    events,
    new FixedClock(),
    models.skillFiles,
    models.fingerprint,
    mock<TaskRunner>({ refreshInstructions: async () => undefined }),
  );
  await skills.load();
  const created: unknown[] = [];
  const agentTypesService = mock<AgentTypesService>({
    create: async (input: AgentTypeInput, floorId?: string, proposal?: LibraryProposal) => {
      created.push({ input, floorId, proposal });
      const [type, invalid] = models.agentTypeRules.createAgentType(
        `type-${created.length}`,
        input,
        floorId,
      );
      if (invalid) return Fail(invalid);
      const stored = { ...type, ...(proposal ? { proposal } : {}) };
      await types.save(stored);
      return Ok(stored);
    },
  });
  const staff = new InMemoryRepository<StaffMember>(options.staff ?? []);
  const left: string[] = [];
  const staffService = mock<StaffService>({
    leave: async (member: StaffMember, stillFree: (floor: Floor) => boolean) => {
      if (!stillFree(aFloor())) return Ok(false);
      if (options.leaveFails) return Fail(new StorageFailure('leave'));
      left.push(member.id);
      await staff.remove(member.id);
      return Ok(true);
    },
  });
  const service = new LibraryProposalsService(
    journal,
    access,
    workspace,
    skills,
    agentTypesService,
    types,
    staff,
    staffService,
    options.manifest ?? models.agentManifest,
    models.libraryProposals,
    models.taskLifecycle,
    events,
  );
  return { service, skills, types, staff, events, entries, removed, left, created, skillRecords };
}

const stagedSkill = (id: string, extra: Record<string, Entry> = {}): Record<string, Entry> => ({
  [`${STAGED}/${id}`]: { kind: 'folder' },
  [`${STAGED}/${id}/SKILL.md`]: { kind: 'file', text: skillText(id) },
  ...extra,
});

describe('LibraryProposalsService', () => {
  describe('proposing a skill', () => {
    it('reads the staged SKILL.md and the files beside it, nested ones too, and proposes it for its task', async () => {
      // Arrange
      const { service, skills } = await office({
        entries: stagedSkill('record-video', {
          [`${STAGED}/record-video/scripts`]: { kind: 'folder' },
          [`${STAGED}/record-video/scripts/record.mjs`]: { kind: 'file', text: 'record();' },
          [`${STAGED}/record-video/image.png`]: { kind: 'file', binary: true },
        }),
      });

      // Act
      const [skill, failure] = await service.proposeSkill('task-1', 'record-video', 'Ada');

      // Assert
      expect(failure).toBeUndefined();
      expect(skill).toMatchObject({
        id: 'record-video',
        floors: ['floor-1'],
        files: [{ path: 'scripts/record.mjs', text: 'record();' }],
        proposal: { taskId: 'task-1', taskTitle: 'Grow', name: 'Ada' },
      });
      expect(skills.list()).toEqual([]);
      expect(skills.proposals().map((one) => one.id)).toEqual(['record-video']);
    });

    it('proposes without a person’s name', async () => {
      // Arrange
      const { service } = await office({ entries: stagedSkill('post') });

      // Act
      const [skill] = await service.proposeSkill('task-1', 'post');

      // Assert
      expect(skill?.proposal).toEqual({ taskId: 'task-1', taskTitle: 'Grow' });
    });

    it('refuses a task that is gone and a folder that is gone', async () => {
      // Arrange
      const { service } = await office({ entries: stagedSkill('post'), seat: false });
      const gone = await office({ tasks: [] });

      // Act
      const [, noSeat] = await service.proposeSkill('task-1', 'post');
      const [, noTask] = await gone.service.proposeSkill('task-1', 'post');

      // Assert
      expect(noSeat).toEqual(new TaskNotFoundFailure('task-1'));
      expect(noTask).toEqual(new TaskNotFoundFailure('task-1'));
    });

    it.each(['Post', 'a_b', '', '-x', 'x'.repeat(65)])('refuses the id %j', async (id) => {
      // Arrange
      const { service } = await office();

      // Act
      const [, failure] = await service.proposeSkill('task-1', id);

      // Assert
      expect(failure).toBeInstanceOf(InvalidSkillFailure);
    });

    it('refuses a SKILL.md that is missing, a link, binary or unreadable', async () => {
      // Arrange
      const missing = await office();
      const link = await office({
        entries: stagedSkill('post', {
          [`${STAGED}/post/SKILL.md`]: { kind: 'link', resolves: 'secrets.md' },
        }),
      });
      const binary = await office({
        entries: stagedSkill('post', {
          [`${STAGED}/post/SKILL.md`]: { kind: 'file', binary: true },
        }),
      });
      const unreadable = await office({ entries: stagedSkill('post') });
      unreadable.entries.delete(`${STAGED}/post/SKILL.md`);
      unreadable.entries.set(`${STAGED}/post/SKILL.md`, { kind: 'file', text: skillText('post') });

      // Act
      const results = await Promise.all([
        missing.service.proposeSkill('task-1', 'post'),
        link.service.proposeSkill('task-1', 'post'),
        binary.service.proposeSkill('task-1', 'post'),
      ]);

      // Assert
      expect(results.map(([, failure]) => (failure as InvalidSkillFailure).message)).toEqual([
        `The office cannot read ${STAGED}/post/SKILL.md in your folder.`,
        `${STAGED}/post/SKILL.md must be a file in your folder, not a link to one elsewhere.`,
        `${STAGED}/post/SKILL.md must be a text file.`,
      ]);
    });

    it('refuses a SKILL.md the office cannot read after finding it', async () => {
      // Arrange
      const { service, entries } = await office({ entries: stagedSkill('post') });
      entries.set(`${STAGED}/post/SKILL.md`, { kind: 'folder' });

      // Act
      const [, failure] = await service.proposeSkill('task-1', 'post');

      // Assert
      expect(failure).toEqual(
        new InvalidSkillFailure(`The office cannot read ${STAGED}/post/SKILL.md in your folder.`),
      );
    });

    it('refuses a SKILL.md the office finds but cannot read', async () => {
      // Arrange
      const { service } = await office({ entries: stagedSkill('post'), readFails: true });

      // Act
      const [, failure] = await service.proposeSkill('task-1', 'post');

      // Assert
      expect(failure).toEqual(
        new InvalidSkillFailure(`The office cannot read ${STAGED}/post/SKILL.md in your folder.`),
      );
    });

    it('refuses a link anywhere in the folder, so it can never point outside it', async () => {
      // Arrange
      const { service } = await office({
        entries: stagedSkill('post', {
          [`${STAGED}/post/notes.md`]: { kind: 'link', resolves: '../x' },
        }),
      });

      // Act
      const [, failure] = await service.proposeSkill('task-1', 'post');

      // Assert
      expect(failure).toEqual(
        new InvalidSkillFailure(
          `${STAGED}/post/notes.md is a link: a skill's folder holds only its own files.`,
        ),
      );
    });

    it('refuses a folder it cannot list, and an entry it cannot look at', async () => {
      // Arrange
      const unlisted = await office({ entries: stagedSkill('post'), listFails: true });
      const unseen = await office({
        entries: stagedSkill('post', { [`${STAGED}/post/extra.txt`]: { kind: 'file', text: 'x' } }),
        kindFails: `${STAGED}/post/extra.txt`,
      });

      // Act
      const [, noList] = await unlisted.service.proposeSkill('task-1', 'post');
      const [, noKind] = await unseen.service.proposeSkill('task-1', 'post');

      // Assert
      expect(noList).toEqual(
        new InvalidSkillFailure(`The office cannot read ${STAGED}/post in your folder.`),
      );
      expect(noKind).toEqual(
        new InvalidSkillFailure(`The office cannot read ${STAGED}/post/extra.txt in your folder.`),
      );
    });

    it('refuses a folder with too many files, and goes no deeper than four folders', async () => {
      // Arrange
      const many = Object.fromEntries(
        Array.from({ length: 201 }, (_, index) => [
          `${STAGED}/post/f${index}.txt`,
          { kind: 'file', text: 'x' } as Entry,
        ]),
      );
      const crowded = await office({ entries: stagedSkill('post', many) });
      const deep = await office({
        entries: stagedSkill('post', {
          [`${STAGED}/post/a`]: { kind: 'folder' },
          [`${STAGED}/post/a/b`]: { kind: 'folder' },
          [`${STAGED}/post/a/b/c`]: { kind: 'folder' },
          [`${STAGED}/post/a/b/c/d`]: { kind: 'folder' },
          [`${STAGED}/post/a/b/c/d/deep.txt`]: { kind: 'file', text: 'x' },
          [`${STAGED}/post/a/b/c/ok.txt`]: { kind: 'file', text: 'x' },
        }),
      });

      // Act
      const [, tooMany] = await crowded.service.proposeSkill('task-1', 'post');
      const [skill] = await deep.service.proposeSkill('task-1', 'post');

      // Assert
      expect(tooMany).toEqual(
        new InvalidSkillFailure(
          `${STAGED}/post holds too many files: keep it to scripts, references and templates.`,
        ),
      );
      expect(skill?.files?.map((file) => file.path)).toEqual(['a/b/c/ok.txt']);
    });

    it('refuses a name already in the library, and a name that is not its folder’s, and an invalid SKILL.md', async () => {
      // Arrange
      const taken = await office({
        entries: stagedSkill('post'),
        skills: [
          {
            id: 'post',
            description: '',
            userInvocable: false,
            text: '',
            builtIn: false,
            createdAt: TEST_NOW,
            updatedAt: TEST_NOW,
          },
        ],
      });
      const renamed = await office({
        entries: stagedSkill('post', {
          [`${STAGED}/post/SKILL.md`]: { kind: 'file', text: skillText('other') },
        }),
      });
      const invalid = await office({
        entries: stagedSkill('post', {
          [`${STAGED}/post/SKILL.md`]: { kind: 'file', text: 'no frontmatter' },
        }),
      });

      // Act
      const [, inLibrary] = await taken.service.proposeSkill('task-1', 'post');
      const [, mismatch] = await renamed.service.proposeSkill('task-1', 'post');
      const [, notSkill] = await invalid.service.proposeSkill('task-1', 'post');

      // Assert
      expect(inLibrary).toEqual(
        new InvalidSkillFailure('The library already has a skill called post.'),
      );
      expect(mismatch).toEqual(
        new InvalidSkillFailure(
          `The name in ${STAGED}/post/SKILL.md is other, but its folder is post: make them the same.`,
        ),
      );
      expect(renamed.skills.get('other')).toBeUndefined();
      expect(notSkill).toBeInstanceOf(InvalidSkillFailure);
    });

    it('refuses an eleventh skill from one task, and not another task’s', async () => {
      // Arrange
      const { service } = await office({
        entries: stagedSkill('next'),
        skills: Array.from({ length: 10 }, (_, index) => ({
          id: `s${index}`,
          description: '',
          userInvocable: false,
          text: '',
          builtIn: false,
          createdAt: TEST_NOW,
          updatedAt: TEST_NOW,
          proposal: { taskId: 'task-1', taskTitle: 'Grow' },
        })),
      });

      // Act
      const [, failure] = await service.proposeSkill('task-1', 'next');

      // Assert
      expect(failure).toEqual(new InvalidSkillFailure('A task proposes at most 10 skills.'));
    });
  });

  describe('proposing an agent type', () => {
    it('proposes it for its task, capped by its author, on the author’s harness, and says what it lowered', async () => {
      // Arrange
      const { service, skills, created } = await office({
        types: [
          anAgentType({
            id: 'director',
            title: 'Director',
            builtIn: false,
            harnessId: 'gemini',
            tools: ['terminal'],
            mayWrite: false,
          }),
        ],
        skills: [
          {
            id: 'post-to-linkedin',
            description: '',
            userInvocable: false,
            text: '',
            builtIn: false,
            createdAt: TEST_NOW,
            updatedAt: TEST_NOW,
            proposal: { taskId: 'task-1', taskTitle: 'Grow' },
          },
        ],
      });
      expect(skills.proposals()).toHaveLength(1);

      // Act
      const [proposed, failure] = await service.proposeType('task-1', AGENT_MD, 'Ada');

      // Assert
      expect(failure).toBeUndefined();
      expect(proposed?.capped).toEqual(['may-write', 'tools: browser']);
      expect(proposed?.agentType).toMatchObject({
        title: 'Content writer',
        harnessId: 'gemini',
        mayWrite: false,
        mayRun: false,
        tools: ['terminal'],
        skills: ['post-to-linkedin'],
        floorId: 'floor-1',
        proposal: { taskId: 'task-1', taskTitle: 'Grow', name: 'Ada' },
      });
      expect(created).toHaveLength(1);
    });

    it('proposes without a person’s name', async () => {
      // Arrange
      const { service } = await office();

      // Act
      const [proposed] = await service.proposeType(
        'task-1',
        AGENT_MD.replace('skills: post-to-linkedin\n', ''),
      );

      // Assert
      expect(proposed?.agentType.proposal).toEqual({ taskId: 'task-1', taskTitle: 'Grow' });
    });

    it('takes a manifest that names no skills as naming none', async () => {
      // Arrange
      const manifest = mock<AgentManifest>({
        parseAgentManifest: () =>
          Ok({ title: 'Writer', instructions: 'Write.', defaultRunMode: 'manual' as const }),
      });
      const { service } = await office({ manifest });

      // Act
      const [proposed, failure] = await service.proposeType('task-1', 'ignored');

      // Assert
      expect(failure).toBeUndefined();
      expect(proposed?.agentType.title).toBe('Writer');
    });

    it('refuses a task that is gone, a type that does not read, one with no title, and a title already taken', async () => {
      // Arrange
      const gone = await office({ tasks: [] });
      const { service } = await office();
      const noSkills = AGENT_MD.replace('skills: post-to-linkedin\n', '');

      // Act
      const [, noTask] = await gone.service.proposeType('task-1', noSkills);
      const [, unread] = await service.proposeType('task-1', 'nothing');
      const [, untitled] = await service.proposeType(
        'task-1',
        noSkills.replace('title: Content writer\n', ''),
      );
      const [, taken] = await service.proposeType(
        'task-1',
        noSkills.replace('Content writer', 'director'),
      );

      // Assert
      expect(noTask).toEqual(new TaskNotFoundFailure('task-1'));
      expect(unread).toBeInstanceOf(InvalidAgentTypeFailure);
      expect(untitled).toEqual(
        new InvalidAgentTypeFailure('An agent type needs a title: add title: to the frontmatter.'),
      );
      expect(taken).toEqual(
        new InvalidAgentTypeFailure(
          'An agent type called director already exists. Choose another title.',
        ),
      );
    });

    it('refuses a skill that is not in the library or that another task proposed, listing the ones it may name', async () => {
      // Arrange
      const { service } = await office({
        skills: [
          {
            id: 'post-to-linkedin',
            description: '',
            userInvocable: false,
            text: '',
            builtIn: false,
            createdAt: TEST_NOW,
            updatedAt: TEST_NOW,
            proposal: { taskId: 'task-9', taskTitle: 'Other' },
          },
        ],
      });

      // Act
      const [, failure] = await service.proposeType('task-1', AGENT_MD);

      // Assert
      expect(failure).toEqual(
        new InvalidAgentTypeFailure(
          'The skill post-to-linkedin is not in the library. There is no skill you may name.',
        ),
      );
    });

    it('refuses when the author’s own type is gone, and a sixth type from one task', async () => {
      // Arrange
      const orphan = await office({ types: [] });
      const full = await office({
        types: [
          anAgentType({ id: 'director', title: 'Director', builtIn: false }),
          ...Array.from({ length: 5 }, (_, index) =>
            anAgentType({
              id: `p${index}`,
              title: `P${index}`,
              builtIn: false,
              proposal: { taskId: 'task-1', taskTitle: 'Grow' },
            }),
          ),
        ],
      });
      const noSkills = AGENT_MD.replace('skills: post-to-linkedin\n', '');

      // Act
      const [, noAuthor] = await orphan.service.proposeType('task-1', noSkills);
      const [, tooMany] = await full.service.proposeType('task-1', noSkills);

      // Assert
      expect(noAuthor).toEqual(
        new InvalidAgentTypeFailure('Your own agent type is gone, so no type can be proposed.'),
      );
      expect(tooMany).toEqual(
        new InvalidAgentTypeFailure('A task proposes at most 5 agent types.'),
      );
    });

    it('reports a store that fails, whatever it was asked', async () => {
      // Arrange
      const { service, types } = await office();
      types.failOn('list', new StorageFailure('disk'));

      // Act
      const [, failure] = await service.proposeType('task-1', AGENT_MD);

      // Assert
      expect(failure).toEqual(new StorageFailure('disk'));
    });

    it('passes on why the office could not create the type', async () => {
      // Arrange
      const { service } = await office();
      const noSkills = AGENT_MD.replace('skills: post-to-linkedin\n', '');

      // Act
      const [proposed, failure] = await service.proposeType(
        'task-1',
        noSkills
          .replace(/Write posts[^\n]*/, '')
          .replace('title: Content writer', `title: ${'x'.repeat(200)}`),
      );

      // Assert
      expect(failure).toBeInstanceOf(InvalidAgentTypeFailure);
      expect(proposed).toBeUndefined();
    });
  });

  describe('keeping', () => {
    it('keeps a skill: it joins the library and its staged folder is tidied away', async () => {
      // Arrange
      const { service, skills, removed, events } = await office({ entries: stagedSkill('post') });
      await service.proposeSkill('task-1', 'post');

      // Act
      const [, failure] = await service.keep('skill', 'post');

      // Assert
      expect(failure).toBeUndefined();
      expect(skills.list().map((skill) => skill.id)).toEqual(['post']);
      expect(removed).toEqual([`${STAGED}/post`]);
      expect(events.ofType('office.changed').length).toBeGreaterThan(0);
    });

    it('leaves a staged folder that became a link, or whose task is gone, alone', async () => {
      // Arrange
      const linked = await office({ entries: stagedSkill('post') });
      await linked.service.proposeSkill('task-1', 'post');
      linked.entries.set(`${STAGED}/post`, { kind: 'link' });
      const gone = await office({ entries: stagedSkill('post') });
      await gone.service.proposeSkill('task-1', 'post');
      gone.entries.clear();

      // Act
      await linked.service.keep('skill', 'post');
      await gone.service.keep('skill', 'post');

      // Assert
      expect(linked.removed).toEqual([]);
      expect(gone.removed).toEqual([]);
      expect(linked.skills.list()).toHaveLength(1);
    });

    it('keeps a skill whose task seat is gone', async () => {
      // Arrange
      const { service, skills } = await office({
        seat: false,
        skills: [
          {
            id: 'post',
            description: '',
            userInvocable: false,
            text: skillText('post'),
            builtIn: false,
            createdAt: TEST_NOW,
            updatedAt: TEST_NOW,
            proposal: { taskId: 'task-1', taskTitle: 'Grow' },
          },
        ],
      });

      // Act
      const [, failure] = await service.keep('skill', 'post');

      // Assert
      expect(failure).toBeUndefined();
      expect(skills.list()).toHaveLength(1);
    });

    it('keeps a type with the skills it names that were proposed, and leaves its person’s kind alone', async () => {
      // Arrange
      const { service, skills, types } = await office({ entries: stagedSkill('post-to-linkedin') });
      await service.proposeSkill('task-1', 'post-to-linkedin');
      const [proposed] = await service.proposeType('task-1', AGENT_MD);

      // Act
      const [, failure] = await service.keep('agentType', proposed!.agentType.id);

      // Assert
      expect(failure).toBeUndefined();
      expect(types.find(proposed!.agentType.id)).not.toHaveProperty('proposal');
      expect(skills.list().map((skill) => skill.id)).toEqual(['post-to-linkedin']);
    });

    it('keeps a type that names a kept skill without touching it', async () => {
      // Arrange
      const { service, skills } = await office({
        skills: [
          {
            id: 'post-to-linkedin',
            description: '',
            userInvocable: false,
            text: '',
            builtIn: false,
            createdAt: TEST_NOW,
            updatedAt: TEST_NOW,
          },
        ],
      });
      const [proposed] = await service.proposeType('task-1', AGENT_MD);

      // Act
      const [, failure] = await service.keep('agentType', proposed!.agentType.id);

      // Assert
      expect(failure).toBeUndefined();
      expect(skills.list()).toHaveLength(1);
    });

    it('keeps a proposed type that names no skills', async () => {
      // Arrange
      const { service, types } = await office({
        types: [
          anAgentType({ id: 'director', title: 'Director', builtIn: false }),
          anAgentType({
            id: 'plain',
            title: 'Plain',
            builtIn: false,
            proposal: { taskId: 'task-1', taskTitle: 'Grow' },
          }),
        ],
      });

      // Act
      const [, failure] = await service.keep('agentType', 'plain');

      // Assert
      expect(failure).toBeUndefined();
      expect(types.find('plain')).not.toHaveProperty('proposal');
    });

    it('refuses what is not a proposal, and a title kept meanwhile', async () => {
      // Arrange
      const { service, types } = await office({
        skills: [
          {
            id: 'kept',
            description: '',
            userInvocable: false,
            text: '',
            builtIn: false,
            createdAt: TEST_NOW,
            updatedAt: TEST_NOW,
          },
        ],
      });
      const noSkills = AGENT_MD.replace('skills: post-to-linkedin\n', '');
      const [proposed] = await service.proposeType('task-1', noSkills);
      await types.save(anAgentType({ id: 'late', title: 'CONTENT WRITER', builtIn: false }));

      // Act
      const [, notSkill] = await service.keep('skill', 'kept');
      const [, notType] = await service.keep('agentType', 'director');
      const [, none] = await service.keep('agentType', 'nope');
      const [, taken] = await service.keep('agentType', proposed!.agentType.id);

      // Assert
      expect(notSkill).toEqual(new InvalidSkillFailure('kept is not a proposed skill.'));
      expect(notType).toEqual(
        new InvalidAgentTypeFailure('director is not a proposed agent type.'),
      );
      expect(none).toEqual(new InvalidAgentTypeFailure('nope is not a proposed agent type.'));
      expect(taken).toEqual(
        new InvalidAgentTypeFailure(
          'An agent type called Content writer was kept meanwhile. Rename this one or drop it.',
        ),
      );
    });

    it('reports a store that fails', async () => {
      // Arrange
      const { service, types } = await office();
      const noSkills = AGENT_MD.replace('skills: post-to-linkedin\n', '');
      const [proposed] = await service.proposeType('task-1', noSkills);
      const id = proposed!.agentType.id;
      types.failOn('get', new StorageFailure('get'));
      const [, getFailure] = await service.keep('agentType', id);
      types.failOn('get', undefined as never);
      types.failOn('list', new StorageFailure('list'));
      const [, listFailure] = await service.keep('agentType', id);
      types.failOn('list', undefined as never);
      types.failOn('save', new StorageFailure('save'));

      // Act
      const [, saveFailure] = await service.keep('agentType', id);

      // Assert
      expect([getFailure, listFailure, saveFailure]).toEqual([
        new StorageFailure('get'),
        new StorageFailure('list'),
        new StorageFailure('save'),
      ]);
    });
  });

  describe('dropping', () => {
    it('drops a skill and tidies its folder', async () => {
      // Arrange
      const { service, skills, removed } = await office({ entries: stagedSkill('post') });
      await service.proposeSkill('task-1', 'post');

      // Act
      const [, failure] = await service.drop('skill', 'post');

      // Assert
      expect(failure).toBeUndefined();
      expect(skills.get('post')).toBeUndefined();
      expect(removed).toEqual([`${STAGED}/post`]);
    });

    it('refuses to drop a skill a proposed type names, until that type is dropped', async () => {
      // Arrange
      const { service, skills } = await office({ entries: stagedSkill('post-to-linkedin') });
      await service.proposeSkill('task-1', 'post-to-linkedin');
      const [proposed] = await service.proposeType('task-1', AGENT_MD);

      // Act
      const [, refused] = await service.drop('skill', 'post-to-linkedin');
      await service.drop('agentType', proposed!.agentType.id);
      const [, dropped] = await service.drop('skill', 'post-to-linkedin');

      // Assert
      expect(refused).toEqual(
        new InvalidSkillFailure(
          'The proposed agent type Content writer uses post-to-linkedin. Drop that type first.',
        ),
      );
      expect(dropped).toBeUndefined();
      expect(skills.get('post-to-linkedin')).toBeUndefined();
    });

    it('drops a type, and its idle people leave', async () => {
      // Arrange
      const { service, types, left } = await office({
        staff: [aStaffMember({ id: 'staff-9', agentTypeId: 'type-1' })],
        tasks: [
          aTask({ id: 'task-1', title: 'Grow', agentTypeId: 'director', staffId: 'staff-1' }),
          aTask({ id: 'task-2', agentTypeId: 'type-1', staffId: 'staff-9', status: 'closed' }),
        ],
      });
      const noSkills = AGENT_MD.replace('skills: post-to-linkedin\n', '');
      const [proposed] = await service.proposeType('task-1', noSkills);

      // Act
      const [, failure] = await service.drop('agentType', proposed!.agentType.id);

      // Assert
      expect(failure).toBeUndefined();
      expect(left).toEqual(['staff-9']);
      expect(types.find(proposed!.agentType.id)).toBeUndefined();
    });

    it.each([
      ['a person of it is working', { staffId: 'staff-9', agentTypeId: 'other' }],
      ['work is waiting for it', { staffId: undefined, agentTypeId: 'type-1' }],
    ])('refuses to drop a type while %s', async (_name, task) => {
      // Arrange
      const { service, types, left } = await office({
        staff: [aStaffMember({ id: 'staff-9', agentTypeId: 'type-1' })],
        tasks: [
          aTask({ id: 'task-1', title: 'Grow', agentTypeId: 'director', staffId: 'staff-1' }),
          aTask({ id: 'task-2', status: 'working', ...task }),
        ],
      });
      const noSkills = AGENT_MD.replace('skills: post-to-linkedin\n', '');
      const [proposed] = await service.proposeType('task-1', noSkills);

      // Act
      const [, failure] = await service.drop('agentType', proposed!.agentType.id);

      // Assert
      expect(failure).toEqual(
        new InvalidAgentTypeFailure(
          'Someone is still working as Content writer. Drop it when their work ends.',
        ),
      );
      expect(left).toEqual([]);
      expect(types.find(proposed!.agentType.id)).toBeDefined();
    });

    it('reports a person who cannot leave, and keeps the type', async () => {
      // Arrange
      const { service, types } = await office({
        staff: [aStaffMember({ id: 'staff-9', agentTypeId: 'type-1' })],
        leaveFails: true,
      });
      const noSkills = AGENT_MD.replace('skills: post-to-linkedin\n', '');
      const [proposed] = await service.proposeType('task-1', noSkills);

      // Act
      const [, failure] = await service.drop('agentType', proposed!.agentType.id);

      // Assert
      expect(failure).toEqual(new StorageFailure('leave'));
      expect(types.find(proposed!.agentType.id)).toBeDefined();
    });

    it('refuses what is not a proposal', async () => {
      // Arrange
      const { service } = await office();

      // Act
      const [, skill] = await service.drop('skill', 'none');
      const [, type] = await service.drop('agentType', 'director');

      // Assert
      expect(skill).toEqual(new InvalidSkillFailure('none is not a proposed skill.'));
      expect(type).toEqual(new InvalidAgentTypeFailure('director is not a proposed agent type.'));
    });

    it('reports a store that fails, and a person who cannot leave', async () => {
      // Arrange
      const { service, types, staff } = await office({
        staff: [aStaffMember({ id: 'staff-9', agentTypeId: 'type-1' })],
      });
      const noSkills = AGENT_MD.replace('skills: post-to-linkedin\n', '');
      const [proposed] = await service.proposeType('task-1', noSkills);
      const id = proposed!.agentType.id;
      types.failOn('get', new StorageFailure('get'));
      const [, getFailure] = await service.drop('agentType', id);
      types.failOn('get', undefined as never);
      staff.failOn('list', new StorageFailure('staff'));
      const [, staffFailure] = await service.drop('agentType', id);
      staff.failOn('list', undefined as never);
      types.failOn('remove', new StorageFailure('remove'));

      // Act
      const [, removeFailure] = await service.drop('agentType', id);

      // Assert
      expect([getFailure, staffFailure, removeFailure]).toEqual([
        new StorageFailure('get'),
        new StorageFailure('staff'),
        new StorageFailure('remove'),
      ]);
    });

    it('reports a skill’s store that fails', async () => {
      // Arrange
      const { service, types, skillRecords } = await office({ entries: stagedSkill('post') });
      await service.proposeSkill('task-1', 'post');
      types.failOn('list', new StorageFailure('list'));
      const [, listFailure] = await service.drop('skill', 'post');
      types.failOn('list', undefined as never);
      skillRecords.failOn('remove', new StorageFailure('remove'));

      // Act
      const [, removeFailure] = await service.drop('skill', 'post');

      // Assert
      expect([listFailure, removeFailure]).toEqual([
        new StorageFailure('list'),
        new StorageFailure('remove'),
      ]);
    });
  });
});
