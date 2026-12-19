import { existsSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StoredIds } from '../../domain/models/StoredIds';
import type { TaskPlace } from '../../domain/models/TaskPlace';
import { WorkspaceFailure } from '../../domain/models/WorkspaceFailure';
import type { Checkpoints } from '../../domain/ports/Checkpoints';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { GitCommand } from '../git-command/GitCommand';

/** Folders nobody wants kept, ignored by the checkpoints even when the project does not ignore them. */
const LEFT_OUT = ['node_modules/', '.venv/', '__pycache__/'];

/**
 * Checkpoints kept in a repository of their own per task, in the task's folder on its floor, with the task's folder as its
 * work tree: the project's own repository (or the lack of one) is never touched, and what the project ignores is left out.
 */
@Injectable()
export class GitCheckpoints implements Checkpoints {
  constructor(
    private readonly folder: OfficeDataFolder,
    private readonly git: GitCommand,
    private readonly ids: StoredIds,
  ) {}

  async take(
    place: TaskPlace,
    folder: string,
    label: string,
  ): Promise<Result<void, WorkspaceFailure>> {
    const [store, failure] = await this.store(place, folder, label);
    if (failure) return Fail(failure);
    const [, chainFailure] = await this.chain(
      store,
      folder,
      () => ['add', '-A'],
      () => ['write-tree'],
      (tree) => [
        '-c',
        'user.name=Office',
        '-c',
        'user.email=office@localhost',
        'commit-tree',
        tree,
        '-m',
        label,
      ],
      (commit) => ['update-ref', this.refOf(label), commit],
    );
    return chainFailure ? Fail(chainFailure) : Ok(undefined);
  }

  async changed(
    place: TaskPlace,
    folder: string,
    label: string,
  ): Promise<Result<readonly string[], WorkspaceFailure>> {
    const [store, failure] = await this.existing(place, label);
    if (failure) return Fail(failure);
    const [listed, chainFailure] = await this.chain(
      store,
      folder,
      () => ['add', '-A'],
      () => ['diff', '--cached', '--name-only', this.refOf(label)],
    );
    return chainFailure ? Fail(chainFailure) : Ok(listed.split('\n').filter(Boolean));
  }

  async restore(
    place: TaskPlace,
    folder: string,
    label: string,
  ): Promise<Result<void, WorkspaceFailure>> {
    const [store, failure] = await this.existing(place, label);
    if (failure) return Fail(failure);
    // What is new since joins the checkpoints' index first, so putting the checkpoint back removes it.
    const [, chainFailure] = await this.chain(
      store,
      folder,
      () => ['add', '-A'],
      () => ['read-tree', '-u', '--reset', this.refOf(label)],
    );
    return chainFailure ? Fail(chainFailure) : Ok(undefined);
  }

  async drop(place: TaskPlace): Promise<void> {
    const store = this.storeOf(place);
    if (store) await rm(store, { recursive: true, force: true });
  }

  /** The task's repository, made the first time. */
  private async store(
    place: TaskPlace,
    folder: string,
    label: string,
  ): Promise<Result<string, WorkspaceFailure>> {
    const store = this.storeOf(place);
    if (!store || !this.ids.isSafe(label))
      return Fail(new WorkspaceFailure('That checkpoint name is not valid.'));
    if (existsSync(join(store, 'HEAD'))) return Ok(store);
    await mkdir(store, { recursive: true });
    const [, failure] = await this.git.run(folder, ['init', '-q', '--bare', store]);
    if (failure) return Fail(failure);
    await writeFile(join(store, 'info', 'exclude'), `${LEFT_OUT.join('\n')}\n`);
    return Ok(store);
  }

  private async existing(
    place: TaskPlace,
    label: string,
  ): Promise<Result<string, WorkspaceFailure>> {
    const store = this.storeOf(place);
    return store && this.ids.isSafe(label) && existsSync(join(store, 'HEAD'))
      ? Ok(store)
      : Fail(new WorkspaceFailure('That turn has no checkpoint.'));
  }

  private storeOf(place: TaskPlace): string | undefined {
    return this.ids.isSafePlace(place)
      ? this.folder.floorPath(place.floorId, 'tasks', place.taskId, 'checkpoints')
      : undefined;
  }

  /** Runs git steps one after the other, each given what the one before printed; the first that fails stops them. */
  private async chain(
    store: string,
    folder: string,
    ...steps: readonly ((before: string) => readonly string[])[]
  ): Promise<Result<string, WorkspaceFailure>> {
    let printed = '';
    for (const step of steps) {
      const [output, failure] = await this.git.run(folder, [
        '--git-dir',
        store,
        '--work-tree',
        folder,
        ...step(printed.trim()),
      ]);
      if (failure) return Fail(failure);
      printed = output;
    }
    return Ok(printed);
  }

  private refOf(label: string): string {
    return `refs/turns/${label}`;
  }
}
