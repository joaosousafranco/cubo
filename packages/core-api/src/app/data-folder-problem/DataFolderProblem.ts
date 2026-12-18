// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FolderAccess } from '@cubo/contract/kernel/FolderAccess';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FileSystemErrors } from '../../adapters/file-system-errors/FileSystemErrors';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AccessRefusalCheck } from '../../domain/models/AccessRefusalCheck';
import { StorageFailure } from '../../domain/models/StorageFailure';

const ELSEWHERE_UNIX =
  'Cubo with CUBO_HOME set to a folder you own, for example:\n  CUBO_HOME="$HOME/cubo-data" cubo';

/**
 * What to tell the person when the office cannot use its data folder as it starts: the folder and, when their account
 * may not write in it, how to give it back on their system or to choose another with CUBO_HOME. Never a stack trace.
 */
@Injectable()
export class DataFolderProblem {
  constructor(
    private readonly errors: FileSystemErrors,
    private readonly accessRefusalCheck: AccessRefusalCheck,
    private readonly folderAccess: FolderAccess,
  ) {}

  describe(folder: string, problem: unknown, platform: NodeJS.Platform): string {
    const error = problem instanceof StorageFailure ? problem.error : problem;
    if (!this.accessRefusalCheck.isAccessRefused(this.errors.codeOf(error)))
      return `Cubo could not use its data folder, ${folder}: ${this.errors.messageOf(error)}`;
    const refused = `Cubo may not write in its data folder, ${folder}.`;
    const system = this.folderAccess.accessSystemOf(platform);
    if (system === 'windows') {
      return [
        refused,
        'In File Explorer, right-click it, choose Properties > Security > Edit and give your account Full control,',
        'or start Cubo with CUBO_HOME set to a folder you own, for example:',
        '  set CUBO_HOME=%USERPROFILE%\\cubo-data',
      ].join('\n');
    }
    // The folder may not be there yet: the fix makes it as well.
    const fix = this.folderAccess.makeFolderFixFor(system, folder);
    if (!fix) return `${refused}\nStart ${ELSEWHERE_UNIX}`;
    return `${refused}\nGive your account the folder:\n  ${fix}\nor start ${ELSEWHERE_UNIX}`;
  }
}
