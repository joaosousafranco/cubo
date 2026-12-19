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
    [{ name: 'KeptScriptNotFoundFailure', scriptId: 's-1' }, 'That script was removed.'],
    [
      { name: 'HiddenAgentTypeFailure', agentTypeId: 'floor-director', message: 'x' },
      'That agent type belongs to the office: nobody is hired as it or changed to it, no work is given to it, and it is not edited.',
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
});
