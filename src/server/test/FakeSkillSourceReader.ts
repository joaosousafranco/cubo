import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { SkillSourceFailure } from '../domain/models/library/failures/SkillSourceFailure';
import type { RepositorySkillFile } from '../domain/models/library/RepositorySkills';
import type { SkillFile } from '../domain/models/library/Skill';
import type { RegistrySnapshot } from '../domain/models/library/SkillSource';
import type { SkillSourceReader } from '../domain/ports/SkillSourceReader';

/** Pages and repositories by address; any other address cannot be read. Counts how often each repository is read. */
export class FakeSkillSourceReader implements SkillSourceReader {
  readonly pages = new Map<string, string>();
  readonly repositories = new Map<string, readonly RepositorySkillFile[]>();
  readonly reads: string[] = [];
  /** The files of each skill folder, by `url#folder`. */
  readonly folders = new Map<string, readonly SkillFile[]>();
  /** What a sync reads, by `url` or, for a pinned one, `url@ref`. */
  readonly snapshots = new Map<string, RegistrySnapshot>();
  /** Each sync's address and pin. */
  readonly synced: (readonly [string, string | undefined])[] = [];
  private held: Promise<void> | undefined;

  /** Syncs wait until the returned function is called. */
  hold(): () => void {
    let release = () => {};
    this.held = new Promise((resolve) => {
      release = resolve;
    });
    return () => {
      this.held = undefined;
      release();
    };
  }

  async page(url: string): Promise<Result<string, SkillSourceFailure>> {
    const html = this.pages.get(url);
    return html === undefined ? Fail(new SkillSourceFailure(`${url} answered 404.`)) : Ok(html);
  }

  async repository(url: string): Promise<Result<readonly RepositorySkillFile[], SkillSourceFailure>> {
    this.reads.push(url);
    const files = this.repositories.get(url);
    return files ? Ok(files) : Fail(new SkillSourceFailure(`${url} could not be cloned.`));
  }

  async skillFolder(url: string, folder: string): Promise<Result<readonly SkillFile[], SkillSourceFailure>> {
    const files = this.folders.get(`${url}#${folder}`);
    return files ? Ok(files) : Fail(new SkillSourceFailure(`${url} could not be cloned.`));
  }

  async snapshot(url: string, ref?: string): Promise<Result<RegistrySnapshot, SkillSourceFailure>> {
    this.synced.push([url, ref]);
    await this.held;
    const snapshot = this.snapshots.get(ref ? `${url}@${ref}` : url);
    return snapshot ? Ok(snapshot) : Fail(new SkillSourceFailure(`${url} could not be cloned.`));
  }
}
