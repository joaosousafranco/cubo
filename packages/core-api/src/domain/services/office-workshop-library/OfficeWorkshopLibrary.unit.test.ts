import { anAgentType } from '../../../../test/builders';
import { TestModels } from '../../../../test/TestModels';
import { testOffice } from '../../../../test/TestOffice';
import { AgentTypeNotFoundFailure } from '../../models/AgentTypeNotFoundFailure';
import { InvalidRuleFailure } from '../../models/InvalidRuleFailure';
import { RuleNotFoundFailure } from '../../models/RuleNotFoundFailure';
import { SkillNotFoundFailure } from '../../models/SkillNotFoundFailure';
import { StorageFailure } from '../../models/StorageFailure';
import { OfficeWorkshopLibrary } from './OfficeWorkshopLibrary';

const models = new TestModels();

const SKILL = '---\nname: lint\ndescription: Lints\n---\nRun the linter.';
const AGENT = '---\ntitle: Reviewer\nharness: harness-1\nrun-mode: plan\n---\nReview.';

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
    models.workshopRules,
    models.manifestText,
    models.officeTools,
  );
  return { office, library };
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
    const [type] = await library.save('agentType', AGENT, undefined, 'floor-1');
    const [changed] = await library.save('skill', SKILL.replace('Run', 'Always run'), 'lint');
    const [added] = await library.save(
      'skill',
      SKILL.replace('lint', 'format'),
      undefined,
      'floor-1',
    );
    const [rule] = await library.save(
      'rule',
      '---\nkind: instruction\ntitle: Tests first\n---\nWrite the test.',
      'x',
      'floor-1',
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
});
