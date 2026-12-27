import type { AccessSystem } from '@cubo/contract/kernel/FolderAccess';
import type { StarterTeam } from '@cubo/contract/kernel/Interview';
import { PlainTexts } from '@cubo/contract/kernel/PlainTexts';
import type { RunMode } from '@cubo/contract/kernel/RunMode';
import { Fail, mock, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { aFloor, anAgentType, aTask } from '../../../../test/builders';
import { TestModels } from '../../../../test/TestModels';
import { testOffice } from '../../../../test/TestOffice';
import { TEST_NOW } from '../../../../test/TestSystem';
import { FileNotFoundFailure } from '../../models/FileNotFoundFailure';
import { FileNotReadableFailure } from '../../models/FileNotReadableFailure';
import type { FileContent } from '../../models/Files';
import { FloorNotFoundFailure } from '../../models/FloorNotFoundFailure';
import { InvalidNotebookEntryFailure } from '../../models/InvalidNotebookEntryFailure';
import { InvalidPathFailure } from '../../models/InvalidPathFailure';
import { InvalidRepeatFailure } from '../../models/InvalidRepeatFailure';
import { InvalidTaskFailure } from '../../models/InvalidTaskFailure';
import { DEFAULT_SETTINGS } from '../../models/OfficeSettings';
import { OracleFailure } from '../../models/OracleFailure';
import type { RepeatInput } from '../../models/Repeat';
import { StorageFailure } from '../../models/StorageFailure';
import type { FolderInspector } from '../../ports/System';
import type { WorkspaceFiles } from '../../ports/WorkspaceFiles';
import type { OfficeOracle, OracleQuestion } from '../office-oracle/OfficeOracle';
import type { SettingsService } from '../settings-service/SettingsService';
import type { TaskRepeats } from '../task-repeats/TaskRepeats';
import type { NewTaskInput, TaskStart, TasksService } from '../tasks-service/TasksService';
import { FloorInterview } from './FloorInterview';

const models = new TestModels();

const NEW_FLOOR = aFloor({
  id: 'floor-9',
  name: 'shop',
  path: '/work/shop',
  departments: [],
  interview: { state: 'pending' },
});
const TESTER = anAgentType({ id: 'tester', title: 'Tester', description: 'Tests things' });
const TEMPORARY = anAgentType({ id: 'tmp', title: 'Only once', temporary: true });
const HIDDEN = anAgentType({ id: 'floor-director', title: 'Floor director', hidden: true });
const PROPOSED = anAgentType({
  id: 'drafted',
  title: 'Drafted',
  proposal: { taskId: 'task-9', taskTitle: 'Build a team' },
});

const FILES: Readonly<Record<string, FileContent>> = {
  'README.md': { kind: 'text', text: '# Shop\nSells things.', size: 20 },
  'package.json': { kind: 'binary', size: 3 },
  'AGENTS.md': { kind: 'text', text: '   ', size: 3 },
};

const TEAM: StarterTeam = {
  hires: [
    { agentTypeId: 'software-engineer', department: 'Build', reason: 'Writes it' },
    { agentTypeId: 'tester', department: 'build ', reason: 'Tests it' },
    { agentTypeId: 'software-engineer', department: 'Engineering', reason: 'Joins the others' },
  ],
  autonomy: { preset: 'careful', reason: 'It is live' },
  loop: { instruction: 'Check new issues', everyMinutes: 30, reason: 'They come daily' },
  firstTask: {
    title: 'Cart tests',
    prompt: 'Add tests to the cart',
    reason: 'Nothing covers it',
    playbookId: 'quick',
  },
  notes: [{ kind: 'gotcha', text: 'Run the stub server before the e2e suite.' }],
};

type Options = {
  readonly reply?: Result<string, OracleFailure>;
  readonly listing?: 'fails';
  /** A file the account may not read. */
  readonly unreadable?: string;
  readonly create?: (input: NewTaskInput) => Result<TaskStart, InvalidTaskFailure>;
  readonly schedule?: 'fails';
  readonly runMode?: RunMode;
  /** The system the office runs on. */
  readonly system?: AccessSystem;
};

function interview(options: Options = {}) {
  const office = testOffice({
    floors: [
      aFloor({ departments: [{ id: 'dep-1', name: 'Engineering', color: 'violet' }] }),
      NEW_FLOOR,
    ],
    agentTypes: [anAgentType(), TESTER, TEMPORARY, HIDDEN, PROPOSED],
    staff: [],
  });
  const questions: OracleQuestion[] = [];
  const created: NewTaskInput[] = [];
  const scheduled: { taskId: string; everySeconds: number; instruction: string }[] = [];
  const create =
    options.create ??
    ((input: NewTaskInput) =>
      Ok({
        task: aTask({ id: `task-${created.length}`, floorId: input.floorId }),
        outcome: 'assigned' as const,
        also: [],
        notStarted: [],
      }));
  const service = new FloorInterview(
    office.floors,
    mock<WorkspaceFiles>({
      find: async () =>
        options.listing
          ? Fail(new InvalidPathFailure(''))
          : Ok({ paths: Object.keys(FILES), truncated: false }),
      read: async (_root: string, path: string) => {
        if (path === options.unreadable) return Fail(new FileNotReadableFailure(path));
        const content = FILES[path];
        return content ? Ok(content) : Fail(new InvalidPathFailure(path));
      },
      // README.md is a link to docs/README.md, which is where a fix gives access; package.json is gone since it was read.
      resolve: async (_root: string, path: string) => {
        if (path === 'package.json') return Fail(new FileNotFoundFailure(path));
        return Ok(path === 'README.md' ? 'docs/README.md' : path);
      },
    }),
    office.agentTypes,
    mock<OfficeOracle>({
      ask: async (question: OracleQuestion) => {
        questions.push(question);
        return options.reply ?? Ok('found: A shop.\nquestion: Who uses it?');
      },
    }),
    mock<FolderInspector>({ system: options.system ?? 'linux' }),
    office.floorsService,
    office.staffService,
    mock<TasksService>({
      create: async (input: NewTaskInput) => {
        created.push(input);
        return create(input);
      },
    }),
    mock<TaskRepeats>({
      schedule: (taskId: string, input: RepeatInput) => {
        scheduled.push({ taskId, ...input });
        return options.schedule ? Fail(new InvalidRepeatFailure('no')) : Ok(aTask({ id: taskId }));
      },
    }),
    office.notebook,
    office.spec,
    office.playbookLibrary,
    mock<SettingsService>({
      current: () => ({ ...DEFAULT_SETTINGS, defaultRunMode: options.runMode ?? 'streamlined' }),
    }),
    office.events,
    office.clock,
    models.interview,
    models.playbookRules,
    models.folderAccess,
    models.autonomy,
    new PlainTexts(),
  );
  return { office, service, questions, created, scheduled };
}

describe('FloorInterview', () => {
  describe('read', () => {
    it('reads the folder’s text files and says what it found, with its questions', async () => {
      // Arrange
      const { service, questions } = interview();
      const signal = new AbortController().signal;

      // Act
      const [reading] = await service.read('floor-9', signal);

      // Assert
      expect({
        reading,
        kind: questions[0]?.kind,
        floorId: questions[0]?.floorId,
        signal: questions[0]?.signal === signal,
        files: questions[0]?.instruction.includes('=== README.md ===\n# Shop\nSells things.'),
        survey: questions[0]?.instruction.includes('The folder holds 3 files.'),
      }).toEqual({
        reading: { found: 'A shop.', read: ['README.md'], questions: ['Who uses it?'] },
        kind: 'interview',
        floorId: 'floor-9',
        signal: true,
        files: true,
        survey: true,
      });
    });

    it('goes on without a file the account may not read, and still answers', async () => {
      // Arrange
      const { service, questions } = interview({ unreadable: 'README.md' });

      // Act
      const [reading, failure] = await service.read('floor-9');

      // Assert
      expect({
        reading,
        failure,
        readme: questions[0]?.instruction.includes('=== README.md ==='),
      }).toEqual({
        reading: {
          found: 'A shop.',
          read: [],
          questions: ['Who uses it?'],
          skipped: {
            folder: '/work/shop',
            paths: ['/work/shop/docs/README.md'],
            more: 0,
            system: 'linux',
            fix: `sudo chown -R "$USER" '/work/shop/docs/README.md' && sudo chmod -R u+rwX '/work/shop/docs/README.md'`,
          },
        },
        failure: undefined,
        readme: false,
      });
    });

    it('says which file it skipped with no command on Windows, where it is said to be when its real place is not known', async () => {
      // Arrange
      const { service, office } = interview({ unreadable: 'package.json', system: 'windows' });
      await office.floors.save({ ...NEW_FLOOR, path: 'C:\\work\\shop\\' });

      // Act
      const [reading] = await service.read('floor-9');

      // Assert
      expect(reading?.skipped).toEqual({
        folder: 'C:\\work\\shop\\',
        paths: ['C:\\work\\shop\\package.json'],
        more: 0,
        system: 'windows',
      });
    });

    it('fails when the model does not say what it found', async () => {
      // Arrange
      const { service } = interview({ reply: Ok('question: Who uses it?') });

      // Act
      const [reading, failure] = await service.read('floor-9');

      // Assert
      expect({ reading, failure }).toEqual({
        reading: undefined,
        failure: new OracleFailure('the model did not say what it found'),
      });
    });

    it('names no skipped files when it read them all', async () => {
      // Arrange
      const { service } = interview();

      // Act
      const [reading] = await service.read('floor-9');

      // Assert
      expect(reading).not.toHaveProperty('skipped');
    });

    it('reads an empty folder when it cannot look through it, and says why the model did not answer', async () => {
      // Arrange
      const { service, questions } = interview({
        listing: 'fails',
        reply: Fail(new OracleFailure('no answer')),
      });

      // Act
      const [, failure] = await service.read('floor-9');

      // Assert
      expect({
        failure,
        empty: questions[0]?.instruction.includes('The folder is empty.'),
        signal: questions[0] !== undefined && 'signal' in questions[0],
      }).toEqual({ failure: new OracleFailure('no answer'), empty: true, signal: false });
    });

    it('fails for a floor that is not there or cannot be read', async () => {
      // Arrange
      const { service, office } = interview();

      // Act
      const [, missing] = await service.read('nowhere');
      office.floors.failOn('get', new StorageFailure('disk'));
      const [, broken] = await service.read('floor-9');

      // Assert
      expect({ missing, broken }).toEqual({
        missing: new FloorNotFoundFailure('nowhere'),
        broken: new StorageFailure('disk'),
      });
    });
  });

  describe('propose', () => {
    it('proposes a team of the office’s lasting types from what it found and the answers', async () => {
      // Arrange
      const { service, questions } = interview({
        reply: Ok(
          'hire: tester | Quality | Tests it\nhire: only-once | X | Y\nhire: floor-director | X | Y\nhire: drafted | X | Y\nautonomy: careful | Live\ntask: Start | Write tests | First',
        ),
      });
      const signal = new AbortController().signal;

      // Act
      const [team] = await service.propose(
        'floor-9',
        'A shop.',
        [{ question: 'Who?', answer: 'Clients' }],
        signal,
      );

      // Assert
      expect({
        team,
        floorId: questions[0]?.floorId,
        answers: questions[0]?.instruction.includes('- Who? → Clients'),
        temporary: questions[0]?.instruction.includes('only-once'),
        hidden: questions[0]?.instruction.includes('floor-director'),
        proposed: questions[0]?.instruction.includes('drafted'),
        signal: questions[0]?.signal === signal,
      }).toEqual({
        team: {
          hires: [{ agentTypeId: 'tester', department: 'Quality', reason: 'Tests it' }],
          autonomy: { preset: 'careful', reason: 'Live' },
          firstTask: { title: 'Start', prompt: 'Write tests', reason: 'First' },
        },
        floorId: 'floor-9',
        answers: true,
        temporary: false,
        hidden: false,
        proposed: false,
        signal: true,
      });
    });

    it('offers the playbooks that fit the floor, and has the first task follow the one the model names', async () => {
      // Arrange
      const { service, questions, office } = interview({
        reply: Ok('task: Start | Write tests | First\nplaybook: Quick | It is small'),
      });
      await office.playbookLibrary.add(
        '---\nname: quick\ndescription: Small changes.\n---\n## Do\nWho: software-engineer\n',
      );
      await office.playbookLibrary.add(
        '---\nname: branchy\ndescription: Git only.\nfloors: git\n---\n## Do\nWho: software-engineer\n',
      );

      // Act
      const [team] = await service.propose('floor-9', 'A shop.', []);

      // Assert
      expect({
        task: team?.firstTask,
        offered: questions[0]?.instruction.includes('- quick: Small changes.'),
        gitOnly: questions[0]?.instruction.includes('branchy'),
      }).toEqual({
        task: { title: 'Start', prompt: 'Write tests', reason: 'First', playbookId: 'quick' },
        offered: true,
        gitOnly: false,
      });
    });

    it('starts the dial from the office’s run mode, never below balanced', async () => {
      // Arrange
      const onYolo = interview({ runMode: 'yolo', reply: Ok('hire: tester | Quality | Tests it') });
      const onManual = interview({
        runMode: 'manual',
        reply: Ok('hire: tester | Quality | Tests it'),
      });
      const onPlan = interview({ runMode: 'plan', reply: Ok('hire: tester | Quality | Tests it') });

      // Act
      const [yolo] = await onYolo.service.propose('floor-9', 'A shop.', []);
      const [manual] = await onManual.service.propose('floor-9', 'A shop.', []);
      const [plan] = await onPlan.service.propose('floor-9', 'A shop.', []);

      // Assert
      expect({
        yolo: yolo?.autonomy.preset,
        yoloPrompt: onYolo.questions[0]?.instruction.includes('The office runs on autopilot'),
        manual: manual?.autonomy.preset,
        manualPrompt: onManual.questions[0]?.instruction.includes('The office runs on balanced'),
        plan: plan?.autonomy.preset,
        planPrompt: onPlan.questions[0]?.instruction.includes('The office runs on balanced'),
      }).toEqual({
        yolo: 'autopilot',
        yoloPrompt: true,
        manual: 'balanced',
        manualPrompt: true,
        plan: 'balanced',
        planPrompt: true,
      });
    });

    it('fails for a missing floor, types it cannot read, or a model that does not answer', async () => {
      // Arrange
      const { service, office } = interview({ reply: Fail(new OracleFailure('timeout')) });

      // Act
      const [, missing] = await service.propose('nowhere', 'x', []);
      const [, silent] = await service.propose('floor-9', 'x', []);
      office.agentTypes.failOn('list', new StorageFailure('disk'));
      const [, types] = await service.propose('floor-9', 'x', []);

      // Assert
      expect({ missing, silent, types }).toEqual({
        missing: new FloorNotFoundFailure('nowhere'),
        silent: new OracleFailure('timeout'),
        types: new StorageFailure('disk'),
      });
    });
  });

  describe('setUp', () => {
    describe('happy path', () => {
      it('opens a department per name, hires the team, sets the dial, keeps the notes, starts the loop and the first task', async () => {
        // Arrange
        const { service, office, created, scheduled } = interview();

        // Act
        const [setUp] = await service.setUp('floor-9', TEAM, '  A shop.  ');

        // Assert
        const floor = office.floors.find('floor-9');
        expect({
          setUp,
          departments: floor?.departments.map(
            ({ name, defaultAgentTypeId }) => `${name}:${defaultAgentTypeId}`,
          ),
          people: office.staff
            .all()
            .map(({ agentTypeId, departmentId }) => `${agentTypeId}@${departmentId}`),
          autonomy: { preset: floor?.autonomy?.preset, planFirst: floor?.autonomy?.planFirst },
          interview: floor?.interview,
          created: created.map(
            ({ prompt, target, playbookId }) => `${prompt} (${target.kind}, ${playbookId})`,
          ),
          scheduled,
          notebook: office.notebook.list().map(({ floorId, kind, text, source, kept }) => ({
            floorId,
            kind,
            text,
            source,
            kept,
          })),
        }).toEqual({
          setUp: { taskId: 'task-2' },
          departments: ['Build:software-engineer', 'Engineering:software-engineer'],
          people: [
            'software-engineer@department-1',
            'tester@department-1',
            'software-engineer@department-2',
          ],
          autonomy: { preset: 'careful', planFirst: false },
          interview: { state: 'done', at: TEST_NOW, outcome: 'accepted', found: 'A shop.' },
          created: ['Check new issues (auto, undefined)', 'Add tests to the cart (auto, quick)'],
          scheduled: [{ taskId: 'task-1', everySeconds: 1800, instruction: 'Check new issues' }],
          notebook: [
            {
              floorId: 'floor-9',
              kind: 'gotcha',
              text: 'Run the stub server before the e2e suite.',
              source: { kind: 'interview' },
              kept: true,
            },
          ],
        });
      });

      it('keeps and runs the loop’s instruction without what would not show', async () => {
        // Arrange
        const { service, created, scheduled } = interview();

        // Act
        await service.setUp('floor-9', {
          hires: [],
          autonomy: { preset: 'balanced', reason: '' },
          loop: { instruction: 'Check\u200b new\u202e issues', everyMinutes: 30, reason: '' },
        });

        // Assert
        expect([created[0]?.prompt, scheduled[0]?.instruction]).toEqual([
          'Check new issues',
          'Check new issues',
        ]);
      });

      it('starts no loop for an instruction made only of what would not show', async () => {
        // Arrange
        const { service, created, scheduled } = interview();

        // Act
        const [, failure] = await service.setUp('floor-9', {
          hires: [],
          autonomy: { preset: 'balanced', reason: '' },
          loop: { instruction: '\u200b\u202e', everyMinutes: 30, reason: '' },
        });

        // Assert
        expect([failure, created, scheduled]).toEqual([undefined, [], []]);
      });

      it('proposes the first spec’s requirements switched on, one capability for each name, to wait for you', async () => {
        // Arrange
        const { service, office } = interview();

        // Act
        await service.setUp('floor-9', {
          hires: [],
          autonomy: { preset: 'balanced', reason: '' },
          spec: [
            {
              capability: 'Checkout',
              title: 'Pay by card',
              statement: 'The shop takes card payments.',
              when: 'a client pays by card',
              then: 'the order is paid',
            },
            {
              capability: 'Checkout',
              title: 'Wrong',
              statement: 'Switched off.',
              when: 'never',
              then: 'never',
              on: false,
            },
            {
              capability: 'checkout',
              title: 'Refund',
              statement: 'The shop refunds a paid order.',
              when: 'a client asks for a refund',
              then: 'the money goes back',
            },
          ],
        });

        // Assert
        expect(
          office.spec.list('floor-9').map(({ name, description, kept, source, requirements }) => ({
            name,
            description,
            kept,
            source,
            requirements: requirements.map(({ title, statement, scenarios }) => ({
              title,
              statement,
              scenarios: scenarios.map(({ when, then }) => `${when} -> ${then}`),
            })),
          })),
        ).toEqual([
          {
            name: 'Checkout',
            description: '',
            kept: false,
            source: { kind: 'interview' },
            requirements: [
              {
                title: 'Pay by card',
                statement: 'The shop takes card payments.',
                scenarios: ['a client pays by card -> the order is paid'],
              },
              {
                title: 'Refund',
                statement: 'The shop refunds a paid order.',
                scenarios: ['a client asks for a refund -> the money goes back'],
              },
            ],
          },
        ]);
      });

      it('keeps the floor’s plan-first setting and sets up a team with no loop and no first task', async () => {
        // Arrange
        const { service, office, created } = interview();
        await office.floorsService.setAutonomy('floor-9', { preset: 'autopilot', planFirst: true });

        // Act
        const [setUp] = await service.setUp('floor-9', {
          hires: [],
          autonomy: { preset: 'balanced', reason: '' },
        });

        // Assert
        const floor = office.floors.find('floor-9');
        expect({
          setUp,
          planFirst: floor?.autonomy?.planFirst,
          found: floor?.interview,
          created,
        }).toEqual({
          setUp: {},
          planFirst: true,
          found: { state: 'done', at: TEST_NOW, outcome: 'accepted' },
          created: [],
        });
      });

      it('has people show their plan first when the office runs on plan and the floor has no dial of its own', async () => {
        // Arrange
        const { service, office } = interview({ runMode: 'plan' });

        // Act
        await service.setUp('floor-9', { hires: [], autonomy: { preset: 'balanced', reason: '' } });

        // Assert
        const floor = office.floors.find('floor-9');
        expect({ preset: floor?.autonomy?.preset, planFirst: floor?.autonomy?.planFirst }).toEqual({
          preset: 'balanced',
          planFirst: true,
        });
      });
    });

    describe('error handling', () => {
      it('stops at the first step that fails, keeping what was set up before it', async () => {
        // Arrange
        const refused = (input: NewTaskInput): Result<TaskStart, InvalidTaskFailure> =>
          Fail(new InvalidTaskFailure(`refused ${input.prompt}`));
        const task = interview({ create: refused });
        const loop = interview({ create: refused });
        const schedule = interview({ schedule: 'fails' });
        const lone = { hires: [], autonomy: TEAM.autonomy };

        // Act
        const results = {
          missing: (await task.service.setUp('nowhere', TEAM))[1],
          department: (
            await task.service.setUp('floor-9', {
              ...lone,
              hires: [{ ...TEAM.hires[0]!, department: ' ' }],
            })
          )[1]?.constructor.name,
          hire: (
            await task.service.setUp('floor-9', {
              ...lone,
              hires: [{ ...TEAM.hires[0]!, agentTypeId: 'gone' }],
            })
          )[1]?.constructor.name,
          loop: (await loop.service.setUp('floor-9', { ...lone, loop: TEAM.loop! }))[1],
          schedule: (await schedule.service.setUp('floor-9', { ...lone, loop: TEAM.loop! }))[1],
          task: (
            await task.service.setUp('floor-9', {
              ...lone,
              firstTask: { title: 'T', prompt: 'Add tests to the cart', reason: '' },
            })
          )[1],
          note: (
            await task.service.setUp('floor-9', { ...lone, notes: [{ kind: 'link', text: ' ' }] })
          )[1],
        };

        // Assert
        expect(results).toEqual({
          missing: new FloorNotFoundFailure('nowhere'),
          department: 'InvalidDepartmentNameFailure',
          hire: 'AgentTypeNotFoundFailure',
          loop: new InvalidTaskFailure('refused Check new issues'),
          schedule: new InvalidRepeatFailure('no'),
          task: new InvalidTaskFailure('refused Add tests to the cart'),
          note: new InvalidNotebookEntryFailure('Say what the floor learned.'),
        });
      });

      it('fails when the dial or the interview cannot be saved', async () => {
        // Arrange
        const dial = interview();
        const done = interview();
        const save = done.office.floors.save.bind(done.office.floors);
        let saves = 0;
        done.office.floors.save = async (floor) => {
          saves += 1;
          return saves === 2 ? Fail(new StorageFailure('full')) : save(floor);
        };
        dial.office.floors.failOn('save', new StorageFailure('disk'));
        const lone = { hires: [], autonomy: TEAM.autonomy };

        // Act
        const [, dialFailure] = await dial.service.setUp('floor-9', lone);
        const [, doneFailure] = await done.service.setUp('floor-9', lone);

        // Assert
        expect({ dialFailure, doneFailure }).toEqual({
          dialFailure: new StorageFailure('disk'),
          doneFailure: new StorageFailure('full'),
        });
      });

      it('skips a spec proposal the floor refuses and still starts the loop and the first task', async () => {
        // Arrange
        const { service, office, created } = interview();
        await office.spec.addCapability('floor-9', { name: 'Checkout', description: 'Kept.' });

        // Act
        const [setUp, failure] = await service.setUp('floor-9', {
          ...TEAM,
          spec: [
            { capability: 'checkout', title: 'T', statement: 'S', when: 'w', then: 't' },
            { capability: ' ', title: 'T', statement: 'S', when: 'w', then: 't' },
            {
              capability: 'Search',
              title: 'By id',
              statement: 'Finds by id.',
              when: 'w',
              then: 't',
            },
          ],
        });

        // Assert
        expect({
          setUp,
          failure,
          created: created.map(({ prompt }) => prompt),
          spec: office.spec.list('floor-9').map(({ name, kept }) => `${name}:${kept}`),
        }).toEqual({
          setUp: { taskId: 'task-2' },
          failure: undefined,
          created: ['Check new issues', 'Add tests to the cart'],
          spec: ['Search:false', 'Checkout:true'],
        });
      });

      it('fails when a spec proposal cannot be saved', async () => {
        // Arrange
        const { service, office } = interview();
        office.specRecords.failOn('save', new StorageFailure('disk'));

        // Act
        const [, failure] = await service.setUp('floor-9', {
          hires: [],
          autonomy: TEAM.autonomy,
          spec: [{ capability: 'Search', title: 'T', statement: 'S', when: 'w', then: 't' }],
        });

        // Assert
        expect(failure).toEqual(new StorageFailure('disk'));
      });
    });
  });

  describe('skip', () => {
    it('leaves the floor empty and keeps what the office found', async () => {
      // Arrange
      const { service, office } = interview();

      // Act
      const [skipped] = await service.skip('floor-9', 'A shop.');
      const [, missing] = await service.skip('nowhere');

      // Assert
      expect({
        interview: skipped?.interview,
        departments: skipped?.departments,
        missing,
        changed: office.events.events.some((event) => event.type === 'office.changed'),
      }).toEqual({
        interview: { state: 'done', at: TEST_NOW, outcome: 'skipped', found: 'A shop.' },
        departments: [],
        missing: new FloorNotFoundFailure('nowhere'),
        changed: true,
      });
    });
  });
});
