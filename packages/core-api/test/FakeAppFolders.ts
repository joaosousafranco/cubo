import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { AppFolderFailure } from '../src/domain/models/AppFolderFailure';
import type { AppFolders } from '../src/domain/ports/AppFolders';

/** App folders whose files the test writes, each under "<folder>/<file>". */
export class FakeAppFolders implements AppFolders {
  readonly files = new Map<string, string>();

  write(folder: string, file: string, text: string): void {
    this.files.set(`${folder}/${file}`, text);
  }

  async read(folder: string, file: string): Promise<Result<string, AppFolderFailure>> {
    const text = this.files.get(`${folder}/${file}`);
    return text === undefined
      ? Fail(new AppFolderFailure(`There is no ${file} in ${folder}.`))
      : Ok(text);
  }
}
