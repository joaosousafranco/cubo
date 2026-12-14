import { existsSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { WorkspaceFailure } from '../../domain/models/workspace/WorkspaceFailure';
import type { Checkpoints } from '../../domain/ports/Checkpoints';
import { runGit } from './GitCommand';

const NAME = /^[\w-]+$/;

/** Folders nobody wants kept, ignored by the checkpoints even when the project does not ignore them. */
const LEFT_OUT = ['node_modules/', '.venv/', '__pycache__/'];

/**
 * Checkpoints kept in a repository of their own per task, under the office's data folder, with the task's folder as its
 * work tree: the project's own repository (or the lack of one) is never touched, and what the project ignores is left out.
 */
export class GitCheckpoints implements Checkpoints {
  constructor(
    private readonly root: string,
    private readonly executable = 'git',
  ) {}

  async take(taskId: string, folder: string, label: string): Promise<Result<void, WorkspaceFailure>> {
    const [store, failure] = await this.store(taskId, folder, label);
    if (failure) return Fail(failure);
    const [, chainFailure] = await this.chain(
      store,
      folder,
      () => ['add', '-A'],
      () => ['write-tree'],
      (tree) => ['-c', 'user.name=Office', '-c', 'user.email=office@localhost', 'commit-tree', tree, '-m', label],
      (commit) => ['update-ref', refOf(label), commit],
    );
    return chainFailure ? Fail(chainFailure) : Ok(undefined);
  }

  async changed(taskId: string, folder: string, label: string): Promise<Result<readonly string[], WorkspaceFailure>> {
    const [store, failure] = await this.existing(taskId, label);
    if (failure) return Fail(failure);
    const [listed, chainFailure] = await this.chain(
      store,
      folder,
      () => ['add', '-A'],
      () => ['diff', '--cached', '--name-only', refOf(label)],
    );
    return chainFailure ? Fail(chainFailure) : Ok(listed.split('\n').filter(Boolean));
  }

  async restore(taskId: string, folder: string, label: string): Promise<Result<void, WorkspaceFailure>> {
    const [store, failure] = await this.existing(taskId, label);
    if (failure) return Fail(failure);
    // What is new since joins the checkpoints' index first, so putting the checkpoint back removes it.
    const [, chainFailure] = await this.chain(
      store,
      folder,
      () => ['add', '-A'],
      () => ['read-tree', '-u', '--reset', refOf(label)],
    );
    return chainFailure ? Fail(chainFailure) : Ok(undefined);
  }

  async drop(taskId: string): Promise<void> {
    if (NAME.test(taskId)) await rm(join(this.root, taskId), { recursive: true, force: true });
  }

  /** The task's repository, made the first time. */
  private async store(taskId: string, folder: string, label: string): Promise<Result<string, WorkspaceFailure>> {
    if (!NAME.test(taskId) || !NAME.test(label))
      return Fail(new WorkspaceFailure('That checkpoint name is not valid.'));
    const store = join(this.root, taskId);
    if (existsSync(join(store, 'HEAD'))) return Ok(store);
    await mkdir(store, { recursive: true });
    const [, failure] = await runGit(folder, ['init', '-q', '--bare', store], this.executable);
    if (failure) return Fail(failure);
    await writeFile(join(store, 'info', 'exclude'), `${LEFT_OUT.join('\n')}\n`);
    return Ok(store);
  }

  private async existing(taskId: string, label: string): Promise<Result<string, WorkspaceFailure>> {
    const store = join(this.root, taskId);
    return NAME.test(taskId) && NAME.test(label) && existsSync(join(store, 'HEAD'))
      ? Ok(store)
      : Fail(new WorkspaceFailure('That turn has no checkpoint.'));
  }

  /** Runs git steps one after the other, each given what the one before printed; the first that fails stops them. */
  private async chain(
    store: string,
    folder: string,
    ...steps: readonly ((before: string) => readonly string[])[]
  ): Promise<Result<string, WorkspaceFailure>> {
    let printed = '';
    for (const step of steps) {
      const [output, failure] = await runGit(
        folder,
        ['--git-dir', store, '--work-tree', folder, ...step(printed.trim())],
        this.executable,
      );
      if (failure) return Fail(failure);
      printed = output;
    }
    return Ok(printed);
  }
}

const refOf = (label: string) => `refs/turns/${label}`;
