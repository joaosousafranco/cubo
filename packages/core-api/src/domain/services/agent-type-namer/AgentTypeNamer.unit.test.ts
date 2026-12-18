import { Fail, mock, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { TestModels } from '../../../../test/TestModels';

import { OracleFailure } from '../../models/OracleFailure';
import type { OfficeOracle, OracleQuestion } from '../office-oracle/OfficeOracle';
import { AgentTypeNamer } from './AgentTypeNamer';

const models = new TestModels();

function namer(answer: Result<string, OracleFailure>) {
  const asked: OracleQuestion[] = [];
  const oracle = mock<OfficeOracle>({
    ask: async (question: OracleQuestion) => {
      asked.push(question);
      return answer;
    },
  });
  return { asked, namer: new AgentTypeNamer(oracle, models.typeIdentityReading) };
}

const INSTRUCTIONS = 'Review every change for security problems.';

describe('AgentTypeNamer', () => {
  it('asks the model for a title and a description when the type has only instructions', async () => {
    // Arrange
    const { namer: types, asked } = namer(
      Ok('Title: Security reviewer\nDescription: Reviews changes for security.'),
    );

    // Act
    const named = await types.name({
      title: ' ',
      instructions: INSTRUCTIONS,
      defaultRunMode: 'plan',
    });

    // Assert
    expect({
      named,
      kind: asked[0]?.kind,
      quoted: asked[0]?.instruction.includes(INSTRUCTIONS),
    }).toEqual({
      named: {
        title: 'Security reviewer',
        description: 'Reviews changes for security.',
        instructions: INSTRUCTIONS,
        defaultRunMode: 'plan',
      },
      kind: 'type-name',
      quoted: true,
    });
  });

  it('keeps a description the user wrote', async () => {
    // Arrange
    const { namer: types } = namer(Ok('Title: Security reviewer\nDescription: Reviews changes.'));

    // Act
    const named = await types.name({
      description: 'Mine',
      instructions: INSTRUCTIONS,
      defaultRunMode: 'plan',
    });

    // Assert
    expect([named.title, named.description]).toEqual(['Security reviewer', 'Mine']);
  });

  it('takes the title from the instructions when the model fails or gives no title', async () => {
    // Arrange
    const failing = namer(Fail(new OracleFailure('timed out'))).namer;
    const silent = namer(Ok('I cannot help with that')).namer;
    const input = { instructions: INSTRUCTIONS, defaultRunMode: 'plan' } as const;

    // Act
    const named = [await failing.name(input), await silent.name(input)];

    // Assert
    expect(named.map((one) => [one.title, one.description])).toEqual([
      ['Review every change for security…', undefined],
      ['Review every change for security…', undefined],
    ]);
  });

  it('asks nothing when the type has a title, or has no instructions to read', async () => {
    // Arrange
    const { namer: types, asked } = namer(Ok('Title: Other'));
    const titled = {
      title: 'Reviewer',
      instructions: INSTRUCTIONS,
      defaultRunMode: 'plan',
    } as const;
    const empty = { title: '', instructions: '  ', defaultRunMode: 'plan' } as const;

    // Act
    const named = [await types.name(titled), await types.name(empty)];

    // Assert
    expect({ named, asked: asked.length }).toEqual({ named: [titled, empty], asked: 0 });
  });
});
