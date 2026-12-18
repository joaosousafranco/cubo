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
});
