import { Fail, mock, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { TestModels } from '../../../../test/TestModels';

import { TEST_NOW } from '../../../../test/TestSystem';
import { OracleFailure } from '../../models/OracleFailure';
import type { Skill } from '../../models/Skill';
import type { OfficeOracle, OracleQuestion } from '../office-oracle/OfficeOracle';
import type { SkillLibrary } from '../skill-library/SkillLibrary';
import { SkillAdvisor } from './SkillAdvisor';

const models = new TestModels();

const aSkill = (id: string): Skill => ({
  id,
  description: `Does ${id}`,
  userInvocable: false,
  text: '',
  builtIn: false,
  createdAt: TEST_NOW,
  updatedAt: TEST_NOW,
});

function advisor(skills: Skill[], answer: Result<string, OracleFailure>) {
  const asked: OracleQuestion[] = [];
  const oracle = mock<OfficeOracle>({
    ask: async (question: OracleQuestion) => {
      asked.push(question);
      return answer;
    },
  });
  return {
    asked,
    advisor: new SkillAdvisor(
      oracle,
      mock<SkillLibrary>({ list: () => skills }),
      models.skillAdvice,
    ),
  };
}

describe('SkillAdvisor', () => {
  it('asks which of the library’s skills fit the type, and keeps those it names', async () => {
    // Arrange
    const { advisor: skills, asked } = advisor(
      [aSkill('plan'), aSkill('review')],
      Ok('review\nunknown'),
    );

    // Act
    const [suggested] = await skills.suggest({ title: 'Reviewer' });

    // Assert
    expect({
      suggested,
      kind: asked[0]?.kind,
      listed: asked[0]?.instruction.includes('- plan: Does plan'),
    }).toEqual({
      suggested: ['review'],
      kind: 'skills',
      listed: true,
    });
  });

  it('asks nothing of an empty library', async () => {
    // Arrange
    const { advisor: skills, asked } = advisor([], Ok('review'));

    // Act
    const [suggested] = await skills.suggest({ title: 'Reviewer' });

    // Assert
    expect({ suggested, asked: asked.length }).toEqual({ suggested: [], asked: 0 });
  });

  it('passes on the model’s failure', async () => {
    // Arrange
    const { advisor: skills } = advisor([aSkill('plan')], Fail(new OracleFailure('timed out')));

    // Act
    const [, failure] = await skills.suggest({ title: 'Reviewer' });

    // Assert
    expect(failure).toEqual(new OracleFailure('timed out'));
  });
});
