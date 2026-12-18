import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import { TestModels } from '../../../test/TestModels';
import { FolderNotDeletableFailure } from './FolderNotDeletableFailure';

const models = new TestModels();

const TOP = Fail(new FolderNotDeletableFailure('top'));
const GUARDED = Fail(new FolderNotDeletableFailure('guarded'));
const FLOOR = Fail(new FolderNotDeletableFailure('floor'));

describe('FolderDeletion', () => {
  it.each([
    ['/', TOP],
    ['/work', TOP],
    ['C:\\', TOP],
    ['C:\\Work\\', TOP],
    ['\\\\server\\share\\work', TOP],
    ['\\\\server\\share\\work\\shop', Ok(undefined)],
    ['/home', TOP],
    ['/Users/You/', GUARDED],
    ['/users/you/.office', GUARDED],
    ['C:\\Users', TOP],
    ['C:\\Users\\you', GUARDED],
    ['/users/you/.office/data', GUARDED],
    ['C:\\Users\\You\\Code\\shop', Ok(undefined)],
    ['/srv/apps', FLOOR],
    ['/srv/apps-old', Ok(undefined)],
    ['/work/shop/', Ok(undefined)],
  ])('decides whether %s may be deleted', (path, expected) => {
    // Act
    const result = models.folderDeletion.checkFolderDeletion(path, {
      home: 'C:\\Users\\You',
      officeData: '/users/you/.office',
      otherFloors: ['/srv/apps/billing'],
    });

    // Assert
    expect(result).toEqual(expected);
  });

  it('puts the worktrees beside the folder', () => {
    // Act
    const paths = [
      models.folderDeletion.worktreesBeside('/work/shop/'),
      models.folderDeletion.worktreesBeside('C:\\work\\shop'),
    ];

    // Assert
    expect(paths).toEqual(['/work/shop.worktrees', 'C:\\work\\shop.worktrees']);
  });
});
