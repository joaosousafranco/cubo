import { mock } from '@jsfsi-core/ts-crossplatform';
import { anAgentType } from '../../../../test/builders';
import { SECURITY_REVIEW_AS_SHIPPED } from '../../../../test/fixtures/securityReviewAt1978386';
import { InMemoryRepository } from '../../../../test/InMemoryRepository';
import { TestModels } from '../../../../test/TestModels';
import { FixedClock, RecordingEvents, TEST_NOW } from '../../../../test/TestSystem';
import type { AgentType } from '../../models/AgentType';
import { BUILT_IN_SKILLS, type BuiltInSkill } from '../../models/BuiltInSkills';
import { InvalidSkillFailure } from '../../models/InvalidSkillFailure';
import { MARKETING_SKILLS } from '../../models/MarketingSkills';
import { RegistryEntryFailure } from '../../models/RegistryEntryFailure';
import type { Skill } from '../../models/Skill';
import { SkillNotFoundFailure } from '../../models/SkillNotFoundFailure';
import { StorageFailure } from '../../models/StorageFailure';
import type { Identified } from '../../ports/Repository';
import type { TaskRunner } from '../task-runner/TaskRunner';
import { SkillLibrary } from './SkillLibrary';

const models = new TestModels();

const skillText = (id: string, description = `What ${id} does.`) =>
  `---\nname: ${id}\ndescription: ${description}\n---\nDo ${id}.`;

const aSkill = (id: string, overrides: Partial<Skill> = {}): Skill => ({
  id,
  description: `What ${id} does.`,
  userInvocable: false,
  text: skillText(id),
  builtIn: false,
  createdAt: TEST_NOW,
  updatedAt: TEST_NOW,
  ...overrides,
});

async function library(skills: Skill[] = [], types: AgentType[] = []) {
  const repository = new InMemoryRepository<Skill>(skills);
  const agentTypes = new InMemoryRepository<AgentType>(types);
  const events = new RecordingEvents();
  const clock = new FixedClock();
  const refreshes: string[] = [];
  const skillLibrary = new SkillLibrary(
    repository,
    agentTypes,
    events,
    clock,
    models.skillFiles,
    models.fingerprint,
    mock<TaskRunner>({ refreshInstructions: async () => void refreshes.push('refreshed') }),
  );
  const [, failure] = await skillLibrary.load();
  return { skillLibrary, repository, agentTypes, events, clock, failure, refreshes };
}

describe('SkillLibrary', () => {
  describe('running sessions', () => {
    const reg = (skillLibrary: SkillLibrary) =>
      skillLibrary.mirror('reg-1', [{ text: skillText('lint'), files: [] }]);

    it.each([
      [
        'adding a skill',
        async (skillLibrary: SkillLibrary) => void skillLibrary.add(skillText('new')),
      ],
      [
        'changing a skill',
        async (skillLibrary: SkillLibrary) =>
          void skillLibrary.update('mine', skillText('mine', 'Better.')),
      ],
      [
        'setting the floors of a skill',
        async (skillLibrary: SkillLibrary) => void skillLibrary.setFloors('mine', ['floor-1']),
      ],
      [
        'removing a skill',
        async (skillLibrary: SkillLibrary) => void (await skillLibrary.remove('mine')),
      ],
      ['mirroring a registry', async (skillLibrary: SkillLibrary) => void reg(skillLibrary)],
      [
        'moving a registry’s skills',
        async (skillLibrary: SkillLibrary) => void skillLibrary.refloor('reg-1', ['floor-1']),
      ],
      [
        'dropping a registry’s skill',
        async (skillLibrary: SkillLibrary) => void (await skillLibrary.forgetSkill('lint')),
      ],
    ])('refreshes the instructions of live sessions after %s', async (_, change) => {
      // Arrange
      const { skillLibrary, refreshes } = await library([
        aSkill('mine'),
        aSkill('lint', { registry: 'reg-1' }),
      ]);

      // Act
      await change(skillLibrary);

      // Assert
      expect(refreshes.length).toBeGreaterThanOrEqual(1);
    });

    it('refreshes nothing when a change is refused', async () => {
      // Arrange
      const { skillLibrary, refreshes } = await library([aSkill('mine')]);

      // Act
      skillLibrary.add('no frontmatter');
      skillLibrary.update('nope', skillText('nope'));
      skillLibrary.setFloors('nope', ['floor-1']);
      await skillLibrary.remove('nope');

      // Assert
      expect(refreshes).toEqual([]);
    });
  });

  it('loads the skills, lists them by id and gives an agent type the ones it uses', async () => {
    // Arrange
    const { skillLibrary, failure } = await library([
      aSkill('test-first'),
      aSkill('review-a-change'),
    ]);

    // Act
    const ids = skillLibrary.list().map((skill) => skill.id);
    const forType = skillLibrary.forType({ skills: ['test-first', 'gone', 'review-a-change'] });

    // Assert
    expect({
      failure,
      ids,
      forType: forType.map((skill) => skill.id),
      none: skillLibrary.forType({}),
    }).toEqual({
      failure: undefined,
      ids: ['review-a-change', 'test-first'],
      forType: ['test-first', 'review-a-change'],
      none: [],
    });
  });

  it('cannot load when the store fails', async () => {
    // Arrange
    const repository = new InMemoryRepository<Skill>();
    repository.failOn('list', new StorageFailure('disk'));
    const skillLibrary = new SkillLibrary(
      repository,
      new InMemoryRepository(),
      new RecordingEvents(),
      new FixedClock(),
      models.skillFiles,
      models.fingerprint,
      mock<TaskRunner>(),
    );

    // Act
    const [, failure] = await skillLibrary.load();

    // Assert
    expect(failure).toBeInstanceOf(StorageFailure);
  });

  it("answers a skill's own text, and why an unknown skill has none", async () => {
    // Arrange
    const { skillLibrary } = await library();
    const text = skillText('readable');
    skillLibrary.add(text);

    // Act
    const found = skillLibrary.text('readable');
    const [, failure] = skillLibrary.text('gone');

    // Assert
    expect({ found, failure }).toEqual({
      found: [text, undefined],
      failure: new SkillNotFoundFailure('gone'),
    });
  });

  it('adds a skill with the files of its folder, and keeps them when it is edited', async () => {
    // Arrange
    const { skillLibrary } = await library();

    // Act
    skillLibrary.add(skillText('scripted'), undefined, [{ path: 'run.sh', text: 'echo' }]);
    const [edited] = skillLibrary.update('scripted', skillText('scripted', 'Better.'));

    // Assert
    expect({
      files: edited?.files,
      read: skillLibrary.file('scripted', 'run.sh'),
      missing: skillLibrary.file('scripted', 'nope.sh')[1],
      gone: skillLibrary.file('gone', 'run.sh')[1],
    }).toEqual({
      files: [{ path: 'run.sh', text: 'echo' }],
      read: ['echo', undefined],
      missing: new SkillNotFoundFailure('scripted/nope.sh'),
      gone: new SkillNotFoundFailure('gone/run.sh'),
    });
  });

  it('adds a skill on one floor, gives it to more floors, and keeps them when it is edited', async () => {
    // Arrange
    const { skillLibrary } = await library();
    skillLibrary.add(skillText('own'), 'floor-1');

    // Act
    const [, failure] = skillLibrary.setFloors('own', ['floor-1', 'floor-2']);
    const [, missing] = skillLibrary.setFloors('gone', ['floor-1']);
    const [edited] = skillLibrary.update('own', skillText('own', 'Better.'));

    // Assert
    expect({ failure, missing: missing?.constructor, floors: edited?.floors }).toEqual({
      failure: undefined,
      missing: SkillNotFoundFailure,
      floors: ['floor-1', 'floor-2'],
    });
  });

  it('adds a skill from its SKILL.md, and refuses one that is invalid or taken', async () => {
    // Arrange
    const { skillLibrary, repository, events } = await library();

    // Act
    const [added] = skillLibrary.add(skillText('test-first'));
    const [, taken] = skillLibrary.add(skillText('test-first'));
    const [, invalid] = skillLibrary.add('no frontmatter');

    // Assert
    expect({
      added: added?.id,
      stored: (await repository.get('test-first'))[0]?.id,
      taken: taken?.message,
      invalid,
      changed: events.ofType('office.changed').length,
    }).toEqual({
      added: 'test-first',
      stored: 'test-first',
      taken: 'The library already has a skill called test-first.',
      invalid: expect.any(InvalidSkillFailure),
      changed: 1,
    });
  });

  it('changes a skill, keeping its name and when it came, and a built-in becomes the user’s', async () => {
    // Arrange
    const { skillLibrary, clock } = await library([
      aSkill('test-first', { builtIn: true, createdAt: '2026-01-01T00:00:00.000Z' }),
    ]);
    clock.set('2026-12-12T00:00:00.000Z');

    // Act
    const [changed] = skillLibrary.update(
      'test-first',
      skillText('test-first', 'Tests before code.'),
    );
    const [, renamed] = skillLibrary.update('test-first', skillText('other'));
    const [, invalid] = skillLibrary.update('test-first', 'nope');
    const [, unknown] = skillLibrary.update('nope', skillText('nope'));

    // Assert
    expect({ changed, renamed, invalid, unknown }).toEqual({
      changed: {
        ...aSkill('test-first', {
          description: 'Tests before code.',
          text: skillText('test-first', 'Tests before code.'),
        }),
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-12-12T00:00:00.000Z',
      },
      renamed: new InvalidSkillFailure(
        "Keep the skill's name test-first; add a new skill for another name.",
      ),
      invalid: expect.any(InvalidSkillFailure),
      unknown: new SkillNotFoundFailure('nope'),
    });
  });

  it('removes a skill, and the agent types that used it lose it', async () => {
    // Arrange
    const { skillLibrary, agentTypes, repository } = await library(
      [aSkill('test-first'), aSkill('review-a-change')],
      [
        anAgentType({ id: 'software-engineer', skills: ['test-first', 'review-a-change'] }),
        anAgentType({ id: 'tester', skills: ['review-a-change'] }),
        anAgentType({ id: 'writer' }),
      ],
    );

    // Act
    const [, failure] = await skillLibrary.remove('test-first');
    const [, unknown] = await skillLibrary.remove('test-first');

    // Assert
    const [types] = await agentTypes.list();
    expect({
      failure,
      unknown,
      skills: types?.map((type) => [type.id, type.skills]),
      left: skillLibrary.list().map((skill) => skill.id),
      stored: (await repository.get('test-first'))[0],
    }).toEqual({
      failure: undefined,
      unknown: new SkillNotFoundFailure('test-first'),
      skills: [
        ['software-engineer', ['review-a-change']],
        ['tester', ['review-a-change']],
        ['writer', undefined],
      ],
      left: ['review-a-change'],
      stored: undefined,
    });
  });

  it.each(['list', 'save'] as const)(
    'keeps a skill when the agent types cannot be %s',
    async (operation) => {
      // Arrange
      const { skillLibrary, agentTypes } = await library(
        [aSkill('test-first')],
        [anAgentType({ skills: ['test-first'] })],
      );
      agentTypes.failOn(operation, new StorageFailure('disk'));

      // Act
      const [, failure] = await skillLibrary.remove('test-first');

      // Assert
      expect({ failure, kept: skillLibrary.get('test-first')?.id }).toEqual({
        failure: expect.any(StorageFailure),
        kept: 'test-first',
      });
    },
  );

  it('keeps a skill whose file cannot be removed, says so, and tells the windows of the types that lost it', async () => {
    // Arrange
    const { skillLibrary, repository, agentTypes, events } = await library(
      [aSkill('test-first')],
      [anAgentType({ skills: ['test-first'] })],
    );
    repository.failOn('remove', new StorageFailure('disk'));

    // Act
    const [, failure] = await skillLibrary.remove('test-first');

    // Assert
    expect({
      failure,
      kept: skillLibrary.get('test-first')?.id,
      types: agentTypes.all().map((type) => type.skills),
      changed: events.ofType('office.changed').length,
    }).toEqual({
      failure: new StorageFailure('disk'),
      kept: 'test-first',
      types: [[]],
      changed: 1,
    });
  });

  describe('proposed skills', () => {
    const PROPOSAL = { taskId: 'task-1', taskTitle: 'Grow the project', name: 'Ada' };

    it('keeps a proposal out of the list but reads it by id, and lists proposals apart', async () => {
      // Arrange
      const { skillLibrary } = await library([
        aSkill('kept'),
        aSkill('zeta', { proposal: PROPOSAL, createdAt: '2026-12-20T10:00:00.000Z' }),
        aSkill('alpha', { proposal: PROPOSAL, createdAt: '2026-12-19T10:00:00.000Z' }),
      ]);

      // Act
      const listed = skillLibrary.list().map((skill) => skill.id);
      const proposed = skillLibrary.proposals().map((skill) => skill.id);

      // Assert
      expect({ listed, proposed, read: skillLibrary.get('alpha')?.proposal }).toEqual({
        listed: ['kept'],
        proposed: ['alpha', 'zeta'],
        read: PROPOSAL,
      });
    });

    it('adds a proposal with its files, refusing a name the library has', async () => {
      // Arrange
      const { skillLibrary, repository } = await library([aSkill('taken')]);
      const files = [{ path: 'scripts/record.mjs', text: 'run' }];

      // Act
      const [added] = skillLibrary.add(skillText('record'), 'floor-1', files, PROPOSAL);
      const [, taken] = skillLibrary.add(skillText('taken'), 'floor-1', [], PROPOSAL);

      // Assert
      expect(added).toMatchObject({ id: 'record', floors: ['floor-1'], proposal: PROPOSAL, files });
      expect(repository.find('record')?.proposal).toEqual(PROPOSAL);
      expect(taken).toEqual(
        new InvalidSkillFailure('The library already has a skill called taken.'),
      );
    });

    it('keeps a proposal: it joins the list', async () => {
      // Arrange
      const { skillLibrary, repository, events } = await library([
        aSkill('record', { proposal: PROPOSAL }),
      ]);

      // Act
      const [kept] = skillLibrary.keepProposal('record');
      const [, missing] = skillLibrary.keepProposal('gone');

      // Assert
      expect(kept?.proposal).toBeUndefined();
      expect(skillLibrary.list().map((skill) => skill.id)).toEqual(['record']);
      expect(repository.find('record')).not.toHaveProperty('proposal');
      expect(events.events).toContainEqual({ type: 'office.changed' });
      expect(missing).toEqual(new SkillNotFoundFailure('gone'));
    });
  });

  describe('built-in skills', () => {
    const BUILT_INS: readonly BuiltInSkill[] = [
      { id: 'delegate', types: ['software-engineer', 'tester'], text: skillText('delegate') },
      { id: 'review', types: ['reviewer', 'software-engineer'], text: skillText('review') },
    ];

    it('brings a built-in still as an earlier office shipped it up to date, and leaves one the user changed', async () => {
      // Arrange
      const old = skillText('delegate', 'Old words.');
      const shipped = aSkill('delegate', {
        text: old,
        builtIn: true,
        floors: ['floor-1'],
        createdAt: 'then',
      });
      const changed = aSkill('review', { text: `${old} Mine.`, builtIn: true });
      const { skillLibrary, repository, clock } = await library([shipped, changed]);
      const seeds = new InMemoryRepository<Identified>([{ id: 'delegate' }, { id: 'review' }]);
      const now = skillText('delegate', 'New words.').replace(
        '---\nDo',
        'user-invocable: true\n---\nDo',
      );

      // Act
      const [, failure] = await skillLibrary.seed(
        [
          { id: 'delegate', types: [], text: now, earlier: [models.fingerprint.fingerprint(old)] },
          {
            id: 'review',
            types: [],
            text: skillText('review'),
            earlier: [models.fingerprint.fingerprint(old)],
          },
        ],
        seeds,
      );

      // Assert
      expect({ failure, stored: repository.all() }).toEqual({
        failure: undefined,
        stored: [
          {
            ...shipped,
            description: 'New words.',
            userInvocable: true,
            text: now,
            updatedAt: clock.now(),
          },
          changed,
        ],
      });
    });

    it('brings the security review up to date from its text as shipped before the security skills, and keeps one the user changed', async () => {
      // Arrange
      const stored = (text: string) =>
        aSkill('security-review', { text, builtIn: true, createdAt: 'then' });
      const unedited = await library([stored(SECURITY_REVIEW_AS_SHIPPED)]);
      const edited = await library([stored(`${SECURITY_REVIEW_AS_SHIPPED}\nMine.`)]);
      const seeds = () =>
        new InMemoryRepository<Identified>(BUILT_IN_SKILLS.map(({ id }) => ({ id })));
      const current = BUILT_IN_SKILLS.find((skill) => skill.id === 'security-review')?.text;

      // Act
      const [, failure] = await unedited.skillLibrary.seed(BUILT_IN_SKILLS, seeds());
      await edited.skillLibrary.seed(BUILT_IN_SKILLS, seeds());

      // Assert
      expect({
        failure,
        upgraded: unedited.repository.all().find((skill) => skill.id === 'security-review')?.text,
        kept: edited.repository.all().find((skill) => skill.id === 'security-review')?.text,
      }).toEqual({
        failure: undefined,
        upgraded: current,
        kept: `${SECURITY_REVIEW_AS_SHIPPED}\nMine.`,
      });
    });

    it('seeds the eight security skills in a new office', async () => {
      // Arrange
      const { skillLibrary, repository } = await library();

      // Act
      const [, failure] = await skillLibrary.seed(
        BUILT_IN_SKILLS,
        new InMemoryRepository<Identified>([]),
      );

      // Assert
      expect({
        failure,
        security: [
          'threat-model',
          'security-requirements',
          'secure-backend',
          'secure-frontend',
          'supply-chain-check',
          'secrets-hygiene',
          'spot-social-engineering',
          'agent-safety-review',
        ].map((id) => repository.all().some((skill) => skill.id === id && skill.builtIn)),
      }).toEqual({
        failure: undefined,
        security: [true, true, true, true, true, true, true, true],
      });
    });

    it('seeds the marketing skills into an office that predates them, giving them to the types that use them, and not one the user removed', async () => {
      // Arrange
      const { skillLibrary, agentTypes } = await library(
        [],
        [
          anAgentType({ id: 'product-marketer', skills: ['mine'] }),
          anAgentType({ id: 'product-owner', skills: ['mine'] }),
        ],
      );
      const seeds = new InMemoryRepository<Identified>([{ id: 'review-conversion' }]);

      // Act
      const [, failure] = await skillLibrary.seed(MARKETING_SKILLS, seeds);

      // Assert
      expect({
        failure,
        seeded: skillLibrary.list().map((skill) => skill.id),
        marketer: (await agentTypes.get('product-marketer'))[0]?.skills,
        owner: (await agentTypes.get('product-owner'))[0]?.skills,
      }).toEqual({
        failure: undefined,
        seeded: [
          'audit-search-visibility',
          'plan-a-launch',
          'position-the-product',
          'profile-competitors',
          'research-customers',
          'write-a-marketing-plan',
          'write-marketing-copy',
        ],
        marketer: [
          'mine',
          'position-the-product',
          'research-customers',
          'profile-competitors',
          'write-marketing-copy',
          'audit-search-visibility',
          'plan-a-launch',
          'write-a-marketing-plan',
        ],
        owner: ['mine', 'position-the-product', 'plan-a-launch'],
      });
    });

    it('leaves a built-in as shipped when its new text is not a skill, and reports a failure to save it', async () => {
      // Arrange
      const old = skillText('delegate');
      const shipped = aSkill('delegate', { text: old, builtIn: true });
      const broken = await library([shipped]);
      const failing = await library([shipped]);
      failing.repository.failOn('save', new StorageFailure('disk full'));
      const seeds = () => new InMemoryRepository<Identified>([{ id: 'delegate' }]);

      // Act
      const [, kept] = await broken.skillLibrary.seed(
        [
          {
            id: 'delegate',
            types: [],
            text: 'No frontmatter.',
            earlier: [models.fingerprint.fingerprint(old)],
          },
        ],
        seeds(),
      );
      const [, failure] = await failing.skillLibrary.seed(
        [
          {
            id: 'delegate',
            types: [],
            text: skillText('delegate', 'New.'),
            earlier: [models.fingerprint.fingerprint(old)],
          },
        ],
        seeds(),
      );

      // Assert
      expect({ kept, stored: broken.repository.all(), failure }).toEqual({
        kept: undefined,
        stored: [shipped],
        failure: new StorageFailure('disk full'),
      });
    });

    it('seeds each built-in once and gives it to the built-in types that use it', async () => {
      // Arrange
      const { skillLibrary, agentTypes, repository } = await library(
        [],
        [anAgentType(), anAgentType({ id: 'tester', skills: ['mine'] })],
      );
      const seeds = new InMemoryRepository<Identified>();

      // Act
      const [, failure] = await skillLibrary.seed(BUILT_INS, seeds);

      // Assert
      expect({
        failure,
        skills: skillLibrary.list().map((skill) => [skill.id, skill.builtIn]),
        stored: (await repository.list())[0]?.map((skill) => skill.id),
        types: (await agentTypes.list())[0]?.map((type) => [type.id, type.skills]),
        seeds: (await seeds.list())[0],
      }).toEqual({
        failure: undefined,
        skills: [
          ['delegate', true],
          ['review', true],
        ],
        stored: ['delegate', 'review'],
        types: [
          ['software-engineer', ['delegate', 'review']],
          ['tester', ['mine', 'delegate']],
        ],
        seeds: [{ id: 'delegate' }, { id: 'review' }],
      });
    });

    it('leaves a built-in the user removed removed, and one they already have as it is', async () => {
      // Arrange
      const own = aSkill('review', { description: 'Mine.' });
      const { skillLibrary, agentTypes } = await library(
        [own],
        [anAgentType({ id: 'reviewer', skills: [] })],
      );
      const seeds = new InMemoryRepository<Identified>([{ id: 'delegate' }]);

      // Act
      const [, failure] = await skillLibrary.seed(BUILT_INS, seeds);

      // Assert
      expect({
        failure,
        skills: skillLibrary.list(),
        reviewer: (await agentTypes.get('reviewer'))[0]?.skills,
        seeds: (await seeds.list())[0]?.map((seed) => seed.id),
      }).toEqual({
        failure: undefined,
        skills: [own],
        reviewer: [],
        seeds: ['delegate', 'review'],
      });
    });

    it('does not give a type a built-in twice, and passes over one whose text is not a skill', async () => {
      // Arrange
      const { skillLibrary, agentTypes } = await library(
        [],
        [anAgentType({ skills: ['delegate'] })],
      );
      const seeds = new InMemoryRepository<Identified>();

      // Act
      await skillLibrary.seed(
        [BUILT_INS[0]!, { id: 'broken', types: ['software-engineer'], text: 'No frontmatter.' }],
        seeds,
      );

      // Assert
      expect({
        developer: (await agentTypes.get('software-engineer'))[0]?.skills,
        skills: skillLibrary.list().map((skill) => skill.id),
        seeds: (await seeds.list())[0]?.map((seed) => seed.id),
      }).toEqual({ developer: ['delegate'], skills: ['delegate'], seeds: ['delegate', 'broken'] });
    });

    it.each([
      ['the seeds cannot be listed', 'seeds', 'list'],
      ['a seed cannot be written down', 'seeds', 'save'],
      ['the agent types cannot be listed', 'agentTypes', 'list'],
      ['an agent type cannot be saved', 'agentTypes', 'save'],
      ['a skill cannot be saved', 'repository', 'save'],
    ] as const)('stops when %s', async (_, where, operation) => {
      // Arrange
      const office = await library([], [anAgentType()]);
      const seeds = new InMemoryRepository<Identified>();
      ({ seeds, agentTypes: office.agentTypes, repository: office.repository })[where].failOn(
        operation,
        new StorageFailure('disk'),
      );

      // Act
      const [, failure] = await office.skillLibrary.seed(BUILT_INS, seeds);

      // Assert
      expect(failure).toEqual(new StorageFailure('disk'));
    });
  });

  describe("a registry's skills", () => {
    it('brings them read-only on its floors, drops those it no longer has, and leaves names taken elsewhere', async () => {
      // Arrange
      const { skillLibrary, repository } = await library([aSkill('mine')]);

      // Act
      const first = skillLibrary.mirror(
        'reg-1',
        [
          { text: skillText('lint'), files: [{ path: 'run.sh', text: 'echo' }] },
          { text: skillText('mine'), files: [] },
          { text: 'not a skill', files: [] },
          { text: skillText('old'), files: [] },
          { text: skillText('lint', 'Twice'), files: [] },
        ],
        ['floor-1'],
      );
      const other = skillLibrary.mirror('reg-2', [{ text: skillText('lint'), files: [] }]);
      const again = skillLibrary.mirror('reg-1', [
        { text: skillText('lint', 'Lints better.'), files: [] },
      ]);

      // Assert
      expect({
        first,
        other,
        again,
        lint: skillLibrary.get('lint'),
        ids: skillLibrary.list().map((skill) => skill.id),
        saved: (await repository.list())[0]?.map((skill) => skill.id),
      }).toEqual({
        first: { kept: ['lint', 'old'], taken: ['mine', 'lint'], unreadable: 1 },
        other: { kept: [], taken: ['lint'], unreadable: 0 },
        again: { kept: ['lint'], taken: [], unreadable: 0 },
        lint: {
          ...aSkill('lint', {
            description: 'Lints better.',
            text: skillText('lint', 'Lints better.'),
          }),
          registry: 'reg-1',
        },
        ids: ['lint', 'mine'],
        saved: ['mine', 'lint'],
      });
    });

    it('moves them between floors, refuses to change or remove one, and forgets them with their registry', async () => {
      // Arrange
      const { skillLibrary } = await library();
      skillLibrary.mirror('reg-1', [{ text: skillText('lint'), files: [] }], ['floor-1']);

      // Act
      skillLibrary.refloor('reg-1', ['floor-2']);
      const moved = skillLibrary.get('lint')?.floors;
      skillLibrary.refloor('reg-1');
      const everywhere = skillLibrary.get('lint')?.floors;
      const [, updating] = skillLibrary.update('lint', skillText('lint', 'Mine now.'));
      const [, removing] = await skillLibrary.remove('lint');
      skillLibrary.forget('reg-1');

      // Assert
      expect({ moved, everywhere, updating, removing, left: skillLibrary.list() }).toEqual({
        moved: ['floor-2'],
        everywhere: undefined,
        updating: new RegistryEntryFailure('lint', 'reg-1'),
        removing: new RegistryEntryFailure('lint', 'reg-1'),
        left: [],
      });
    });
  });
});
