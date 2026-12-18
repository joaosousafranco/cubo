import { TestModels } from '../../../test/TestModels';
import { FileSystemErrors } from '../../adapters/file-system-errors/FileSystemErrors';
import { StorageFailure } from '../../domain/models/StorageFailure';
import { DataFolderProblem } from './DataFolderProblem';

const models = new TestModels();

const refused = (code: string) =>
  Object.assign(new Error(`${code}: permission denied, mkdir '/srv/cubo'`), { code });

describe('DataFolderProblem', () => {
  it('names the folder, the fix and CUBO_HOME when the account may not write in it', () => {
    // Act
    const linux = new DataFolderProblem(
      new FileSystemErrors(),
      models.accessRefusalCheck,
      models.folderAccess,
    ).describe('/srv/cubo', new StorageFailure(refused('EACCES')), 'linux');
    const mac = new DataFolderProblem(
      new FileSystemErrors(),
      models.accessRefusalCheck,
      models.folderAccess,
    ).describe('/Users/ana/.cubo', refused('EPERM'), 'darwin');

    // Assert
    expect([linux, mac]).toEqual([
      [
        'Cubo may not write in its data folder, /srv/cubo.',
        'Give your account the folder:',
        `  sudo mkdir -p '/srv/cubo' && sudo chown -R "$USER" '/srv/cubo' && sudo chmod -R u+rwX '/srv/cubo'`,
        'or start Cubo with CUBO_HOME set to a folder you own, for example:',
        '  CUBO_HOME="$HOME/cubo-data" cubo',
      ].join('\n'),
      expect.stringContaining(
        `sudo mkdir -p '/Users/ana/.cubo' && sudo chown -R "$USER" '/Users/ana/.cubo' && sudo chmod -R u+rwX '/Users/ana/.cubo'`,
      ),
    ]);
  });

  it('only offers CUBO_HOME for a folder no command could hold safely', () => {
    // Act
    const message = new DataFolderProblem(
      new FileSystemErrors(),
      models.accessRefusalCheck,
      models.folderAccess,
    ).describe('/srv/cu\nbo', refused('EACCES'), 'linux');

    // Assert
    expect(message).toBe(
      'Cubo may not write in its data folder, /srv/cu\nbo.\nStart Cubo with CUBO_HOME set to a folder you own, for example:\n  CUBO_HOME="$HOME/cubo-data" cubo',
    );
  });

  it('says how on Windows', () => {
    // Act
    const message = new DataFolderProblem(
      new FileSystemErrors(),
      models.accessRefusalCheck,
      models.folderAccess,
    ).describe('C:\\Users\\ana\\.cubo', refused('EACCES'), 'win32');

    // Assert
    expect(message).toBe(
      [
        'Cubo may not write in its data folder, C:\\Users\\ana\\.cubo.',
        'In File Explorer, right-click it, choose Properties > Security > Edit and give your account Full control,',
        'or start Cubo with CUBO_HOME set to a folder you own, for example:',
        '  set CUBO_HOME=%USERPROFILE%\\cubo-data',
      ].join('\n'),
    );
  });

  it('says what went wrong in a line for any other problem', () => {
    // Act
    const message = new DataFolderProblem(
      new FileSystemErrors(),
      models.accessRefusalCheck,
      models.folderAccess,
    ).describe('/srv/cubo', new StorageFailure(new Error('ENOSPC: no space left')), 'linux');

    // Assert
    expect(message).toBe('Cubo could not use its data folder, /srv/cubo: ENOSPC: no space left');
  });
});
