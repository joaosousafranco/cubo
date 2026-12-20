import { anAgentType } from '../../../../test/builders';
import { TestModels } from '../../../../test/TestModels';
import { testOffice } from '../../../../test/TestOffice';
import { AgentTypeNotFoundFailure } from '../../models/AgentTypeNotFoundFailure';
import { InvalidRuleFailure } from '../../models/InvalidRuleFailure';
import { PlaybookNotFoundFailure } from '../../models/PlaybookNotFoundFailure';
import { RuleNotFoundFailure } from '../../models/RuleNotFoundFailure';
import { SkillNotFoundFailure } from '../../models/SkillNotFoundFailure';
import { StorageFailure } from '../../models/StorageFailure';
import { OfficeWorkshopLibrary } from './OfficeWorkshopLibrary';

const models = new TestModels();

const SKILL = '---\nname: lint\ndescription: Lints\n---\nRun the linter.';
const AGENT = '---\ntitle: Reviewer\nharness: harness-1\nrun-mode: plan\n---\nReview.';
const PLAYBOOK =
  '---\nname: spike\ntitle: Spike\ndescription: Tries an idea out.\n---\n\n## Try\nWho: software-engineer\n\nTry it.';

function setup() {
  const office = testOffice({
    agentTypes: [anAgentType(), anAgentType({ id: 'task-1', temporary: true })],
  });
  office.skills.add(SKILL);
  const library = new OfficeWorkshopLibrary(
    office.agentTypes,
    office.agentTypesService,
    office.skills,
    office.rules,
    office.playbookLibrary,
    models.workshopRules,
    models.manifestText,
    models.officeTools,
  );
  return { office, library };
}

async function withPlaybook() {
  const context = setup();
  await context.office.playbookLibrary.add(PLAYBOOK);
  return context;
}

describe('OfficeWorkshopLibrary', () => {
  it('reads an agent type as its AGENT.md and a skill as its SKILL.md', async () => {
    // Arrange
    const { library } = setup();

    // Act
    const [type] = await library.read('agentType', 'software-engineer');
    const [skill] = await library.read('skill', 'lint');

    // Assert
    expect({
      type: type?.split('\n').slice(0, 2),
      tools: type?.includes('tools: terminal, web'),
      skill,
    }).toEqual({
      type: ['---', 'title: Software Engineer'],
      tools: true,
      skill: SKILL,
    });
  });

  it('cannot read what is gone, a type for one task, a guard rail, or when the store fails', async () => {
    // Arrange
    const { office, library } = setup();
    const failures = [
      (await library.read('agentType', 'gone'))[1],
      (await library.read('agentType', 'task-1'))[1],
      (await library.read('skill', 'gone'))[1],
      (await library.read('rule', 'builtin:force-push'))[1],
    ];
    office.agentTypes.failOn('get', new StorageFailure('disk'));

    // Act
    const [, storage] = await library.read('agentType', 'software-engineer');

    // Assert
    expect([...failures, storage]).toEqual([
      new AgentTypeNotFoundFailure('gone'),
      new AgentTypeNotFoundFailure('task-1'),
      new SkillNotFoundFailure('gone'),
      new RuleNotFoundFailure('builtin:force-push'),
      new StorageFailure('disk'),
    ]);
  });

  it('cannot read a hidden type', async () => {
    // Arrange
    const { office, library } = setup();
    await office.agentTypes.save(anAgentType({ id: 'floor-director', hidden: true }));

    // Act
    const [, failure] = await library.read('agentType', 'floor-director');

    // Assert
    expect(failure).toEqual(new AgentTypeNotFoundFailure('floor-director'));
  });

  it('saves an agent type, a new or changed skill and a new guard rail', async () => {
    // Arrange
    const { office, library } = setup();

    // Act
    const [type] = await library.save('agentType', AGENT, { floorId: 'floor-1' });
    const [changed] = await library.save('skill', SKILL.replace('Run', 'Always run'), {
      targetId: 'lint',
    });
    const [added] = await library.save('skill', SKILL.replace('lint', 'format'), {
      floorId: 'floor-1',
    });
    const [rule] = await library.save(
      'rule',
      '---\nkind: instruction\ntitle: Tests first\n---\nWrite the test.',
      { targetId: 'x', floorId: 'floor-1' },
    );
    const [wide] = await library.save(
      'rule',
      '---\nkind: instruction\ntitle: Small steps\n---\nKeep it small.',
    );

    // Assert
    const saved = office.rules.list().filter((one) => !one.builtIn);
    expect({
      ids: [type, changed, added].map((one) => one?.id),
      skill: office.skills.get('lint')?.text.includes('Always run'),
      floors: office.skills.get('format')?.floors,
      rules: saved.map((one) => [
        one.id === rule?.id || one.id === wide?.id,
        one.title,
        one.floorId,
      ]),
    }).toEqual({
      ids: ['type-1', 'lint', 'format'],
      skill: true,
      floors: ['floor-1'],
      rules: [
        [true, 'Tests first', 'floor-1'],
        [true, 'Small steps', undefined],
      ],
    });
  });

  it('refuses a draft that does not read', async () => {
    // Arrange
    const { library } = setup();

    // Act
    const [, agent] = await library.save('agentType', 'Review.');
    const [, rule] = await library.save('rule', 'Write the test.');

    // Assert
    expect({ agent: agent?.constructor.name, rule }).toEqual({
      agent: 'InvalidAgentTypeFailure',
      rule: new InvalidRuleFailure('A RULE.md starts with frontmatter between two --- lines.'),
    });
  });

  describe('playbooks', () => {
    describe('happy path', () => {
      it('reads a playbook as its PLAYBOOK.md', async () => {
        // Arrange
        const { library } = await withPlaybook();

        // Act
        const [text] = await library.read('playbook', 'spike');

        // Assert
        expect(text).toBe(PLAYBOOK);
      });

      it('adds a new playbook for the whole office and changes one it names', async () => {
        // Arrange
        const { office, library } = await withPlaybook();
        const other = PLAYBOOK.replace('name: spike\ntitle: Spike', 'name: probe\ntitle: Probe');

        // Act
        const [added] = await library.save('playbook', other, { floorId: 'floor-1' });
        const [changed] = await library.save(
          'playbook',
          PLAYBOOK.replace('Try it.', 'Try it fast.'),
          { targetId: 'spike' },
        );

        // Assert
        expect({
          added,
          changed,
          text: office.playbookLibrary.get('spike')?.text.includes('Try it fast.'),
          ids: office.playbookLibrary.list().map((one) => one.id),
        }).toEqual({
          added: { id: 'probe' },
          changed: { id: 'spike' },
          text: true,
          ids: ['probe', 'spike'],
        });
      });

      it('tells a playbook’s agent the agent types it may name, and nothing for other kinds', async () => {
        // Arrange
        const { office, library } = setup();
        await office.agentTypes.save(anAgentType({ id: 'floor-director', hidden: true }));

        // Act
        const context = await library.context('playbook');
        const others = await Promise.all(
          (['agentType', 'skill', 'rule'] as const).map((kind) => library.context(kind)),
        );

        // Assert
        expect({ context, others }).toEqual({
          context: [
            'The agent types a step may name in `Who:` (id — title):',
            '- software-engineer — Software Engineer',
          ].join('\n'),
          others: [undefined, undefined, undefined],
        });
      });
    });

    describe('error handling', () => {
      it('cannot read a playbook that is gone', async () => {
        // Arrange
        const { library } = setup();

        // Act
        const [, failure] = await library.read('playbook', 'gone');

        // Assert
        expect(failure).toEqual(new PlaybookNotFoundFailure('gone'));
      });

      it('refuses a playbook draft that does not read, and a change to one that is gone', async () => {
        // Arrange
        const { library } = setup();

        // Act
        const [, invalid] = await library.save('playbook', 'Try it.');
        const [, gone] = await library.save('playbook', PLAYBOOK, { targetId: 'gone' });

        // Assert
        expect({ invalid: invalid?.constructor.name, gone }).toEqual({
          invalid: 'InvalidPlaybookFailure',
          gone: new PlaybookNotFoundFailure('gone'),
        });
      });

      it('lists no agent types when the store fails', async () => {
        // Arrange
        const { office, library } = setup();
        office.agentTypes.failOn('list', new StorageFailure('disk'));

        // Act
        const context = await library.context('playbook');

        // Assert
        expect(context).toBeUndefined();
      });
    });
  });
});
