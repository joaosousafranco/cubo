import { TestModels } from '../../../test/TestModels';

const models = new TestModels();

/** A text whose quotes pair up only from one repeat to the next. */
const UNPAIRED = "git -C \\\"\\''".repeat(3);

describe('CommandReadings', () => {
  it.each([
    ['as written, with no quotes or folder', 'ls -a', ['ls -a']],
    ['with its spacing made one', 'ls \t\n -a', ['ls -a']],
    [
      'without quotes of either kind',
      `ls 'a' "b" \u201cc\u201d`,
      [`ls 'a' "b" \u201cc\u201d`, 'ls a b c'],
    ],
    ['without a folder', 'git -C app push', ['git -C app push', 'git push']],
    ['without repeated folders', 'git -C a -C b push', ['git -C a -C b push', 'git push']],
    [
      'without the folders of each git',
      'git -C a x git -C b y',
      ['git -C a x git -C b y', 'git x git y'],
    ],
    [
      'without a quoted folder',
      'git -C "a b"c push',
      ['git -C "a b"c push', 'git -C a bc push', 'git push'],
    ],
    [
      'without a quoted folder option',
      `git "-C" a git '-C' b`,
      [`git "-C" a git '-C' b`, 'git -C a git -C b', `git git '-C' b`, 'git git -C b'],
    ],
    [
      'without a quoted folder option and its folder',
      `git "-C" a push`,
      [`git "-C" a push`, 'git -C a push', 'git push'],
    ],
    [
      'with a backslash that keeps a space in a folder',
      'git -C a\\ b push',
      ['git -C a\\ b push', 'git b push', 'git push'],
    ],
    [
      'with a backslash that is part of a path',
      'git -C C:\\app\\ push',
      ['git -C C:\\app\\ push', 'git push'],
    ],
    ['up to a folder that never ends', 'git -C a -C b', ['git -C a -C b', 'git -C b']],
    ['as written with a quote left open', 'git -C "a b', ['git -C "a b', 'git -C a b']],
    ['as written with a backslash at the end', 'git -C a\\', ['git -C a\\']],
    ['as written with an empty folder', 'git -C  push', ['git -C push']],
    [
      'as written with a space where the folder would be',
      "git -C '' ",
      ["git -C '' ", 'git -C  ', 'git '],
    ],
    ['as written where a dash starts the folder', 'git -C -x push', ['git -C -x push']],
    [
      'as written where a quoted dash starts the folder',
      'git -C "-x" push',
      ['git -C "-x" push', 'git -C -x push'],
    ],
    ['as written where git ends another word', 'legit -C a push', ['legit -C a push']],
    [
      'with quotes that pair up across its repeats',
      UNPAIRED,
      [
        UNPAIRED,
        UNPAIRED.replace(/["']/g, ''),
        UNPAIRED.slice(UNPAIRED.lastIndexOf('git')),
        'git -C \\\\',
      ],
    ],
  ])('reads a text %s', (_name, text, readings) => {
    // Act
    const reads = models.commandReadings.of(text);

    // Assert
    expect(reads).toEqual(readings);
  });

  it('looks at each place of a line a set number of times, however many folders pass it', () => {
    // Arrange
    const line = UNPAIRED.repeat(100);
    const looks = vi.spyOn(String.prototype, 'charAt');

    // Act
    models.commandReadings.of(line);
    const looked = looks.mock.calls.length;
    looks.mockRestore();

    // Assert: a place is looked at twice at most, in each of the two ways a backslash is read
    expect(looked).toBeLessThanOrEqual(4 * line.length);
  });
});
