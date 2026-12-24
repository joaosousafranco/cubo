import type { LibraryProposal } from '@cubo/contract/kernel/LibraryProposals';
import { TestModels } from '../../../test/TestModels';
import type { ManifestInput } from './AgentManifest';
import type { AgentType } from './AgentType';
import { InvalidAgentTypeFailure } from './InvalidAgentTypeFailure';
import type { Skill } from './Skill';

const proposals = new TestModels().libraryProposals;

const PROPOSAL: LibraryProposal = { taskId: 'task-1', taskTitle: 'Grow the project' };

const aTask = (id: string, parentTaskId?: string) => ({
  id,
  ...(parentTaskId ? { parentTaskId } : {}),
});

const anAuthor = (fields: Partial<AgentType> = {}): AgentType => ({
  id: 'author',
  title: 'Director',
  description: '',
  instructions: 'Lead.',
  defaultRunMode: 'manual',
  builtIn: false,
  ...fields,
});

const aManifest = (fields: Partial<ManifestInput> = {}): ManifestInput => ({
  title: 'Content writer',
  description: 'Writes posts.',
  instructions: 'Write posts.',
  defaultRunMode: 'manual',
  model: '',
  effort: '',
  skills: [],
  mayWrite: true,
  mayRun: true,
  recurrent: false,
  ...fields,
});

const aSkill = (id: string, proposal?: LibraryProposal): Skill => ({
  id,
  description: '',
  userInvocable: false,
  text: '',
  builtIn: false,
  createdAt: '',
  updatedAt: '',
  ...(proposal ? { proposal } : {}),
});

describe('LibraryProposals.visibleTo', () => {
  const tasks = [
    aTask('task-1'),
    aTask('task-2', 'task-1'),
    aTask('task-3', 'task-2'),
    aTask('task-4'),
  ];

  it('shows what no task proposed to every task', () => {
    // Act
    const visible = proposals.visibleTo(undefined, aTask('task-4'), tasks);

    // Assert
    expect(visible).toBe(true);
  });

  it.each(['task-1', 'task-2', 'task-3'])('shows the proposal of task-1 to %s', (taskId) => {
    // Act
    const visible = proposals.visibleTo(
      PROPOSAL,
      aTask(taskId, taskId === 'task-1' ? undefined : taskId === 'task-2' ? 'task-1' : 'task-2'),
      tasks,
    );

    // Assert
    expect(visible).toBe(true);
  });

  it('hides it from an unrelated task and from the parent of the task that wrote it', () => {
    // Act
    const other = proposals.visibleTo(PROPOSAL, aTask('task-4'), tasks);
    const parent = proposals.visibleTo({ ...PROPOSAL, taskId: 'task-2' }, aTask('task-1'), tasks);
    const sibling = proposals.visibleTo(
      { ...PROPOSAL, taskId: 'task-2' },
      aTask('task-5', 'task-1'),
      [...tasks, aTask('task-5', 'task-1')],
    );

    // Assert
    expect([other, parent, sibling]).toEqual([false, false, false]);
  });

  it('stops on a loop of parents', () => {
    // Arrange
    const loop = [aTask('a', 'b'), aTask('b', 'a')];

    // Act
    const visible = proposals.visibleTo(PROPOSAL, aTask('a', 'b'), loop);

    // Assert
    expect(visible).toBe(false);
  });
});

describe('LibraryProposals.cappedType', () => {
  it('keeps what the author may do when the type asks for less', () => {
    // Arrange
    const author = anAuthor({ tools: ['terminal', 'web', 'browser'] });

    // Act
    const { input, capped } = proposals.cappedType(
      aManifest({ mayWrite: false, mayRun: false, tools: ['web'] }),
      author,
    );

    // Assert
    expect(input).toMatchObject({ mayWrite: false, mayRun: false, tools: ['web'] });
    expect(capped).toEqual([]);
  });

  it('lowers permissions and tools above the author’s, and says what it lowered', () => {
    // Arrange
    const author = anAuthor({ mayWrite: false, mayRun: false, tools: ['web'] });

    // Act
    const { input, capped } = proposals.cappedType(
      aManifest({ tools: ['terminal', 'web', 'browser'] }),
      author,
    );

    // Assert
    expect(input).toMatchObject({ mayWrite: false, mayRun: false, tools: ['web'] });
    expect(capped).toEqual(['may-write', 'may-run', 'tools: browser, terminal']);
  });

  it('caps the default tools of a type that names none by the author’s', () => {
    // Arrange
    const author = anAuthor({ tools: ['web'] });

    // Act
    const { input, capped } = proposals.cappedType(aManifest(), author);

    // Assert
    expect(input.tools).toEqual(['web']);
    expect(capped).toEqual(['tools: terminal']);
  });

  it('leaves what the author may not do unsaid as no more than the author’s, and an unsaid permission open', () => {
    // Act
    const noted = proposals.cappedType(
      aManifest({ mayWrite: false }),
      anAuthor({ mayWrite: false }),
    );
    const open = proposals.cappedType(
      { ...aManifest(), mayWrite: undefined, mayRun: undefined },
      anAuthor(),
    );

    // Assert
    expect(noted.input.mayWrite).toBe(false);
    expect(noted.capped).toEqual([]);
    expect(open.input).toMatchObject({ mayWrite: true, mayRun: true });
  });

  it('runs on the author’s harness whatever the text says', () => {
    // Act
    const own = proposals.cappedType(
      aManifest({ harnessId: 'other' }),
      anAuthor({ harnessId: 'gemini' }),
    );
    const any = proposals.cappedType(aManifest({ harnessId: 'other' }), anAuthor());

    // Assert
    expect(own.input.harnessId).toBe('gemini');
    expect(any.input).not.toHaveProperty('harnessId');
  });

  it('takes the author’s model and effort unless the text names others', () => {
    // Arrange
    const author = anAuthor({ model: 'big', effort: 'high' });

    // Act
    const inherited = proposals.cappedType(aManifest(), author);
    const named = proposals.cappedType(aManifest({ model: 'small', effort: 'low' }), author);
    const none = proposals.cappedType(aManifest(), anAuthor());

    // Assert
    expect(inherited.input).toMatchObject({ model: 'big', effort: 'high' });
    expect(named.input).toMatchObject({ model: 'small', effort: 'low' });
    expect(none.input).toMatchObject({ model: '', effort: '' });
  });
});

describe('LibraryProposals.checkSkills', () => {
  const tasks = [aTask('task-1'), aTask('task-2', 'task-1'), aTask('task-3')];
  const library = [
    aSkill('kept'),
    aSkill('mine', PROPOSAL),
    aSkill('theirs', { ...PROPOSAL, taskId: 'task-3' }),
  ];

  it('accepts kept skills and skills proposed in the same task tree', () => {
    // Act
    const [, failure] = proposals.checkSkills(
      ['kept', 'mine'],
      library,
      aTask('task-2', 'task-1'),
      tasks,
    );

    // Assert
    expect(failure).toBeUndefined();
  });

  it('refuses a skill that does not exist, and lists the ones it may use', () => {
    // Act
    const [, failure] = proposals.checkSkills(['nope'], library, aTask('task-1'), tasks);

    // Assert
    expect(failure).toEqual(
      new InvalidAgentTypeFailure(
        'The skill nope is not in the library. Skills you may name: kept, mine.',
      ),
    );
  });

  it('refuses a skill another task proposed', () => {
    // Act
    const [, failure] = proposals.checkSkills(['theirs'], library, aTask('task-1'), tasks);

    // Assert
    expect(failure).toEqual(
      new InvalidAgentTypeFailure(
        'The skill theirs is not in the library. Skills you may name: kept, mine.',
      ),
    );
  });

  it('says so when there is no skill to name', () => {
    // Act
    const [, failure] = proposals.checkSkills(['x'], [], aTask('task-1'), tasks);

    // Assert
    expect(failure).toEqual(
      new InvalidAgentTypeFailure(
        'The skill x is not in the library. There is no skill you may name.',
      ),
    );
  });
});
