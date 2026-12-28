import i18n from '../../i18n/i18n';
import { failureMessage } from './failureMessage';

describe('failureMessage', () => {
  beforeAll(() => i18n.changeLanguage('en'));

  it.each([
    [{ name: 'FolderNotFoundFailure', path: '/nope' }, 'There is no folder at /nope.'],
    [
      { name: 'InvalidTaskFailure', reason: 'A message needs <some> text.' },
      'A message needs <some> text.',
    ],
    [
      { name: 'FolderNotDeletableFailure', why: 'link' },
      'The office does not delete a folder reached through a link.',
    ],
    [
      { name: 'FolderNotDeletableFailure', why: 'unheard of' },
      'The office does not delete this folder.',
    ],
    [
      { name: 'CopyBlockedFailure', why: 'conflicts', count: 2 },
      '2 files changed on the floor too: pick a version of each in Review, then accept again.',
    ],
    [
      { name: 'CopyBlockedFailure', why: 'locked', count: 1 },
      'Another program holds 1 file, or it may not be written: close it and accept again.',
    ],
    [
      { name: 'SpecPicksNeededFailure', taskId: 'task-1', count: 2 },
      '2 changes to the floor’s spec are out of date: pick whether to apply or skip each, then ship again.',
    ],
    [
      {
        name: 'InvalidKeptScriptFailure',
        why: 'clash',
        floor: 'Billing',
        script: 'db-report',
        message: 'x',
      },
      'The floor Billing keeps its own script named db-report. Rename one of them first.',
    ],
    [
      { name: 'InvalidKeptScriptFailure', why: 'unheard of', message: 'Server words.' },
      'Server words.',
    ],
    [
      {
        name: 'MergeConflictFailure',
        into: 'main',
        files: ['CHANGELOG.md', 'src/a.ts'],
        message: 'x',
      },
      'This branch conflicts with main in CHANGELOG.md and src/a.ts. Keep it as a branch, or send it back to resolve, in Review.',
    ],
    [
      { name: 'CommitFailure', reason: 'git commit failed: Lint failed: notes.md' },
      'The files could not be committed, so nothing was shipped and they stay as they were. Git said: git commit failed: Lint failed: notes.md',
    ],
    [{ name: 'KeptScriptNotFoundFailure', scriptId: 's-1' }, 'That script was removed.'],
    [
      { name: 'HiddenAgentTypeFailure', agentTypeId: 'floor-director', message: 'x' },
      'That agent type belongs to the office: nobody is hired as it or changed to it, no work is given to it, and it is not edited.',
    ],
    [
      { name: 'FloorRuleLimitFailure', limit: 50 },
      'A floor has at most 50 rules in your own words.',
    ],
    [
      { name: 'OfficeRuleLimitFailure', limit: 300 },
      'The office keeps at most 300 rules of its own.',
    ],
    [
      { name: 'SentenceMarksFailure' },
      'A rule in your own words may not hold control characters or characters that change the direction of text.',
    ],
    [{ name: 'MysteryFailure', message: 'It broke' }, 'It broke'],
    [{ name: 'MysteryFailure', reason: 'For a reason' }, 'For a reason'],
    [{ name: 'MysteryFailure', message: '' }, 'Something went wrong.'],
    [{ name: 'MysteryFailure' }, 'Something went wrong.'],
  ])('explains %j', (view, expected) => {
    // Act
    const message = failureMessage(view, i18n.t);

    // Assert
    expect(message).toBe(expected);
  });

  it.each([
    [
      { name: 'FloorRuleLimitFailure', limit: 50 },
      'Um piso tem no máximo 50 regras nas suas palavras.',
    ],
    [
      { name: 'OfficeRuleLimitFailure', limit: 300 },
      'O escritório guarda no máximo 300 regras próprias.',
    ],
    [
      { name: 'SentenceMarksFailure' },
      'Uma regra nas suas palavras não pode conter caracteres de controlo nem caracteres que mudem a direção do texto.',
    ],
  ])('refuses a rule in Portuguese: %j', async (view, expected) => {
    // Arrange
    await i18n.changeLanguage('pt-PT');

    // Act
    const message = failureMessage(view, i18n.t);

    // Assert
    expect(message).toBe(expected);
    await i18n.changeLanguage('en');
  });

  it('asks for spec picks in Portuguese', async () => {
    // Arrange
    await i18n.changeLanguage('pt-PT');

    // Act
    const one = failureMessage(
      { name: 'SpecPicksNeededFailure', taskId: 'task-1', count: 1 },
      i18n.t,
    );
    const two = failureMessage(
      { name: 'SpecPicksNeededFailure', taskId: 'task-1', count: 2 },
      i18n.t,
    );
    await i18n.changeLanguage('en');

    // Assert
    expect([one, two]).toEqual([
      '1 alteração à especificação do piso está desatualizada: escolha se a aplica ou não e entregue de novo.',
      '2 alterações à especificação do piso estão desatualizadas: escolha se aplica ou não cada uma e entregue de novo.',
    ]);
  });

  it('explains a failure whose words depend on a count, in English and in Portuguese', async () => {
    // Arrange: only the plural forms of these words exist, none without a count.
    const one = { name: 'UncommittedWorkFailure', count: 1 };
    const two = { name: 'UncommittedWorkFailure', count: 2 };

    // Act
    const english = [failureMessage(one, i18n.t), failureMessage(two, i18n.t)];
    await i18n.changeLanguage('pt-PT');
    const portuguese = [failureMessage(one, i18n.t), failureMessage(two, i18n.t)];
    await i18n.changeLanguage('en');

    // Assert
    expect({ english, portuguese }).toEqual({
      english: [
        '1 file in the task’s worktree was not committed: use the “Commit and …” buttons in Review.',
        '2 files in the task’s worktree were not committed: use the “Commit and …” buttons in Review.',
      ],
      portuguese: [
        '1 ficheiro na worktree da tarefa não tem commit: use os botões “Fazer commit e …” na Revisão.',
        '2 ficheiros na worktree da tarefa não têm commit: use os botões “Fazer commit e …” na Revisão.',
      ],
    });
  });

  it('explains a merge with nothing to merge, or over a base with uncommitted changes, in both languages', async () => {
    // Arrange
    const nothing = {
      name: 'NothingToMergeFailure',
      branch: 'office/ada',
      into: 'main',
      message: 'Server words.',
    };
    const dirty = { name: 'BaseUncommittedFailure', into: 'main', message: 'Server words.' };

    // Act
    const english = [failureMessage(nothing, i18n.t), failureMessage(dirty, i18n.t)];
    await i18n.changeLanguage('pt-PT');
    const portuguese = [failureMessage(nothing, i18n.t), failureMessage(dirty, i18n.t)];
    await i18n.changeLanguage('en');

    // Assert
    expect({ english, portuguese }).toEqual({
      english: [
        'This branch brings nothing main does not have yet, so there is nothing to merge. Keep it as a branch, or drop it.',
        'main has changes nobody committed. Commit them first, then merge again.',
      ],
      portuguese: [
        'Este ramo não traz nada que main ainda não tenha, por isso não há nada para integrar. Guarde-o como ramo ou descarte-o.',
        'main tem alterações sem commit. Faça commit delas primeiro e integre de novo.',
      ],
    });
  });

  it('explains a commit git refused in Portuguese', async () => {
    // Arrange
    await i18n.changeLanguage('pt-PT');

    // Act
    const message = failureMessage({ name: 'CommitFailure', reason: 'hook <failed>' }, i18n.t);
    await i18n.changeLanguage('en');

    // Assert
    expect(message).toBe(
      'Não foi possível fazer commit dos ficheiros: nada foi entregue e eles ficam como estavam. O git disse: hook <failed>',
    );
  });

  it('explains a kept script refusal in Portuguese', async () => {
    // Arrange
    await i18n.changeLanguage('pt-PT');

    // Act
    const message = failureMessage(
      { name: 'InvalidKeptScriptFailure', why: 'taken', script: 'db-report', message: 'x' },
      i18n.t,
    );
    await i18n.changeLanguage('en');

    // Assert
    expect(message).toBe(
      'Já há um script guardado chamado db-report para este piso. Mude o nome deste ou descarte-o.',
    );
  });

  it('explains a hidden agent type refusal in Portuguese', async () => {
    // Arrange
    await i18n.changeLanguage('pt-PT');

    // Act
    const message = failureMessage(
      { name: 'HiddenAgentTypeFailure', agentTypeId: 'floor-director', message: 'x' },
      i18n.t,
    );
    await i18n.changeLanguage('en');

    // Assert
    expect(message).toBe(
      'Esse tipo de agente pertence ao escritório: ninguém é contratado nem mudado para ele, nenhum trabalho lhe é dado e não se edita.',
    );
  });

  describe('spec refusals', () => {
    const whys = [
      'tooManyCapabilities',
      'tooManyRequirements',
      'nameMissing',
      'nameTooLong',
      'taken',
      'descriptionTooLong',
      'titleMissing',
      'titleTooLong',
      'statementMissing',
      'statementTooLong',
      'noScenarios',
      'tooManyScenarios',
      'whenMissing',
      'whenTooLong',
      'thenMissing',
      'thenTooLong',
      'floorGone',
    ];

    afterEach(() => i18n.changeLanguage('en'));

    describe('happy path', () => {
      it('explains a spec refusal by why, in English and in Portuguese', async () => {
        // Arrange
        const view = { name: 'InvalidSpecFailure', why: 'taken', field: 'name', message: 'x' };

        // Act
        const english = failureMessage(view, i18n.t);
        await i18n.changeLanguage('pt-PT');
        const portuguese = failureMessage(view, i18n.t);

        // Assert
        expect({ english, portuguese }).toEqual({
          english: 'The floor already has a capability by that name.',
          portuguese: 'O piso já tem uma capacidade com esse nome.',
        });
      });

      it.each(whys)('has its own words for %s in both languages', async (why) => {
        // Arrange
        const view = { name: 'InvalidSpecFailure', why, field: 'f', message: 'Server words.' };

        // Act
        const english = failureMessage(view, i18n.t);
        await i18n.changeLanguage('pt-PT');
        const portuguese = failureMessage(view, i18n.t);

        // Assert
        expect([english, portuguese].filter((words) => words === 'Server words.')).toEqual([]);
        expect(portuguese).not.toBe(english);
      });
    });

    describe('error handling', () => {
      it('falls back on what the server said for a reason it does not know', () => {
        // Act
        const message = failureMessage(
          { name: 'InvalidSpecFailure', why: 'unheard of', field: 'f', message: 'Server words.' },
          i18n.t,
        );

        // Assert
        expect(message).toBe('Server words.');
      });
    });
  });
});
