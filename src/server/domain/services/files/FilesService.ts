import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import {
  type ChangeKind,
  diffOf,
  type FileChange,
  type FileContent,
  type FileDiff,
  FLOOR_WORKSPACE,
  type Listing,
  MAX_ARTIFACTS,
  relativePath,
  type TaskArtifact,
  type TaskArtifacts,
  type Workspace,
} from '../../models/files/Files';
import type { FileExistsFailure } from '../../models/files/failures/FileExistsFailure';
import { FileNotFoundFailure } from '../../models/files/failures/FileNotFoundFailure';
import { InvalidPathFailure } from '../../models/files/failures/InvalidPathFailure';
import { WorkspaceNotFoundFailure } from '../../models/files/failures/WorkspaceNotFoundFailure';
import type { Floor } from '../../models/floor/Floor';
import { FloorNotFoundFailure } from '../../models/floor/failures/FloorNotFoundFailure';
import type { StorageFailure } from '../../models/shared/failures/StorageFailure';
import { TaskNotFoundFailure } from '../../models/task/failures/TaskNotFoundFailure';
import { isOpen, ownFolder, type Task } from '../../models/task/Task';
import type { TaskCopy } from '../../models/workspace/TaskCopy';
import type { WorkspaceFailure } from '../../models/workspace/WorkspaceFailure';
import type { FileOpener } from '../../ports/FileOpener';
import type { GitChanges } from '../../ports/GitChanges';
import type { Repository } from '../../ports/Repository';
import type { TaskCopies } from '../../ports/TaskCopies';
import type { FileChangeFailure, FileFailure, WorkspaceFiles } from '../../ports/WorkspaceFiles';
import type { TaskJournal } from '../tasks/TaskJournal';

export type FilesFailure =
  | FloorNotFoundFailure
  | WorkspaceNotFoundFailure
  | StorageFailure
  | InvalidPathFailure
  | FileNotFoundFailure;

export type FileChangesFailure = FilesFailure | FileExistsFailure;

/** The most files a search shows. */
export const MAX_FOUND = 20;

export type FoundFiles = { readonly paths: readonly string[]; readonly truncated: boolean };

/** Git's own folder: the office never changes what is in it. */
const touchesGit = (path: string) => path.split('/').some((segment) => segment.toLowerCase() === '.git');

type Located = { readonly floor: Floor; readonly workspace: Workspace; readonly copy?: TaskCopy };

/** How a copy's change shows among a workspace's changes. */
const COPY_CHANGE: Readonly<Record<TaskArtifact['change'], ChangeKind>> = {
  new: 'added',
  changed: 'modified',
  deleted: 'deleted',
};

/**
 * A floor's files: its folder and its tasks' worktrees and copies, to browse, read, preview and compare with git, or with
 * the base a copy began from.
 */
export class FilesService {
  constructor(
    private readonly floors: Repository<Floor>,
    private readonly tasks: Pick<TaskJournal, 'all' | 'get'>,
    private readonly files: WorkspaceFiles,
    private readonly git: GitChanges,
    private readonly opener: FileOpener,
    private readonly copies: Pick<TaskCopies, 'changes' | 'atBase'>,
  ) {}

  /** The floor's folder, then the worktree or copy of each of its open tasks. */
  async workspaces(floorId: string): Promise<Result<readonly Workspace[], FloorNotFoundFailure | StorageFailure>> {
    const [floor, failure] = await this.floor(floorId);
    if (failure) return Fail(failure);
    const own = this.ownTasks(floor.id)
      .filter(isOpen)
      .map((task) => ownWorkspace(task));
    return Ok([floorWorkspace(floor), ...own]);
  }

  async list(floorId: string, workspaceId: string, path: string | undefined): Promise<Result<Listing, FilesFailure>> {
    return this.inWorkspace(floorId, workspaceId, path, (root, relative) => this.files.list(root, relative));
  }

  async read(
    floorId: string,
    workspaceId: string,
    path: string | undefined,
  ): Promise<Result<FileContent, FilesFailure>> {
    return this.inWorkspace(floorId, workspaceId, path, (root, relative) => this.files.read(root, relative));
  }

  /** Where a file's bytes are, for the browser to show it as it is: the workspace's folder and the file's path in it. */
  async raw(
    floorId: string,
    workspaceId: string,
    path: string | undefined,
  ): Promise<Result<{ readonly root: string; readonly path: string }, FilesFailure>> {
    return this.inWorkspace(floorId, workspaceId, path, async (root, relative) => {
      const [resolved, failure] = await this.files.resolve(root, relative);
      return failure ? Fail(failure) : Ok({ root, path: resolved });
    });
  }

  /** The files in the floor's folder whose path holds every word of a search: none for an empty search. */
  async find(floorId: string, query: string | undefined): Promise<Result<FoundFiles, FilesFailure>> {
    const words = (query ?? '').trim().split(/\s+/).filter(Boolean);
    const [floor, failure] = await this.floor(floorId);
    if (failure) return Fail(failure);
    if (words.length === 0) return Ok({ paths: [], truncated: false });
    return this.files.find(floor.path, words, MAX_FOUND);
  }

  /** A new empty file, or a folder, at a free path whose folder is there. */
  async create(
    floorId: string,
    workspaceId: string,
    path: string,
    kind: 'file' | 'folder',
  ): Promise<Result<void, FileChangesFailure>> {
    return this.changing(floorId, workspaceId, path, (root, relative) => this.files.create(root, relative, kind));
  }

  /** A text file's new text. */
  async write(floorId: string, workspaceId: string, path: string, text: string): Promise<Result<void, FilesFailure>> {
    return this.changing(floorId, workspaceId, path, (root, relative) => this.files.write(root, relative, text));
  }

  /** A file or folder renamed or moved to a free path in the same workspace. */
  async move(
    floorId: string,
    workspaceId: string,
    from: string,
    to: string,
  ): Promise<Result<void, FileChangesFailure>> {
    const [target, failure] = relativePath(to);
    if (failure) return Fail(failure);
    if (target === '' || touchesGit(target)) return Fail(new InvalidPathFailure(to));
    return this.changing(floorId, workspaceId, from, (root, relative) => this.files.move(root, relative, target));
  }

  /** A file, or a folder and all it holds, removed. */
  async remove(floorId: string, workspaceId: string, path: string): Promise<Result<void, FilesFailure>> {
    return this.changing(floorId, workspaceId, path, (root, relative) => this.files.remove(root, relative));
  }

  /** Opens the file in this computer's program for it: of use when the browser runs on the office's computer. */
  async open(floorId: string, workspaceId: string, path: string | undefined): Promise<Result<void, FilesFailure>> {
    const [file, failure] = await this.raw(floorId, workspaceId, path);
    if (failure) return Fail(failure);
    this.opener.open(file.root, file.path);
    return Ok(undefined);
  }

  /**
   * The workspace's files that differ from its last commit, or a copy's from its base; none in the folder of a floor
   * without git.
   */
  async changes(
    floorId: string,
    workspaceId: string,
  ): Promise<Result<readonly FileChange[], FilesFailure | WorkspaceFailure>> {
    const [located, failure] = await this.locate(floorId, workspaceId);
    if (failure) return Fail(failure);
    if (located.copy) {
      const [changed, copyFailure] = await this.copies.changes(located.copy);
      if (copyFailure) return Fail(copyFailure);
      return Ok(changed.map(({ path, change }) => ({ path, change: COPY_CHANGE[change] })));
    }
    if (!usesGit(located)) return Ok([]);
    return this.git.status(located.workspace.path);
  }

  /** A file as its last commit (or a copy's base) has it and as it is now. */
  async diff(
    floorId: string,
    workspaceId: string,
    path: string | undefined,
  ): Promise<Result<FileDiff, FilesFailure | WorkspaceFailure>> {
    const [relative, pathFailure] = relativePath(path);
    if (pathFailure) return Fail(pathFailure);
    const [located, failure] = await this.locate(floorId, workspaceId);
    if (failure) return Fail(failure);
    if (!located.copy && !usesGit(located)) return Ok({ kind: 'none' });
    const [before, gitFailure] = located.copy
      ? await this.copies.atBase(located.copy, relative)
      : await this.git.original(located.workspace.path, relative);
    if (gitFailure) return Fail(gitFailure);
    const [after, readFailure] = await this.files.read(located.workspace.path, relative);
    if (readFailure && !(readFailure instanceof FileNotFoundFailure)) return Fail(readFailure);
    return Ok(diffOf(before, after));
  }

  /**
   * What the task made or changed. A task in a worktree: what its branch changed since it left the base branch, read
   * from the repository once the worktree is gone. A task in a copy: what it changed since the copy's base, nothing once
   * the copy is gone. A task in the floor's folder: the files changed since it started. A sub-task's work is its task's.
   */
  async taskFiles(taskId: string): Promise<Result<TaskArtifacts, FilesFailure | TaskNotFoundFailure>> {
    const found = this.tasks.get(taskId);
    if (!found) return Fail(new TaskNotFoundFailure(taskId));
    const task = (found.parentTaskId && this.tasks.get(found.parentTaskId)) || found;
    const [floor, failure] = await this.floor(task.floorId);
    if (failure) return Fail(failure);
    if (task.copy) {
      const [changed] = await this.copies.changes(task.copy);
      return Ok(changed ? artifacts(changed, task.id) : artifacts([], undefined));
    }
    if (!task.worktree) {
      const [changed, scanFailure] = await this.files.changedSince(floor.path, found.createdAt, MAX_ARTIFACTS);
      if (scanFailure) return Fail(scanFailure);
      return Ok({
        workspaceId: FLOOR_WORKSPACE,
        files: changed.paths.map((path): TaskArtifact => ({ path, change: 'changed' })),
        truncated: changed.truncated,
      });
    }
    const [inWorktree] = await this.git.sinceBase(task.worktree.path, floor.git?.baseBranch);
    if (inWorktree) return Ok(artifacts(inWorktree, task.id));
    const [committed] = await this.git.sinceBase(task.worktree.repository, floor.git?.baseBranch, task.worktree.branch);
    return Ok(artifacts(committed ?? [], undefined));
  }

  /**
   * A file of a task's work as it was where the work began and as it is now: since its branch left the base in a worktree,
   * since its base in a copy, the whole file in the floor's folder. A sub-task's work is its task's.
   */
  async taskDiff(
    taskId: string,
    path: string | undefined,
  ): Promise<Result<FileDiff, FilesFailure | TaskNotFoundFailure | WorkspaceFailure>> {
    const [relative, pathFailure] = relativePath(path);
    if (pathFailure) return Fail(pathFailure);
    const found = this.tasks.get(taskId);
    if (!found) return Fail(new TaskNotFoundFailure(taskId));
    const task = (found.parentTaskId && this.tasks.get(found.parentTaskId)) || found;
    const [floor, failure] = await this.floor(task.floorId);
    if (failure) return Fail(failure);
    let before: FileContent | undefined;
    if (task.worktree) {
      const [original, gitFailure] = await this.git.atBase(task.worktree.path, floor.git?.baseBranch, relative);
      if (gitFailure) return Fail(gitFailure);
      before = original;
    }
    if (task.copy) {
      const [original, copyFailure] = await this.copies.atBase(task.copy, relative);
      if (copyFailure) return Fail(copyFailure);
      before = original;
    }
    const [after, readFailure] = await this.files.read(ownFolder(task) ?? floor.path, relative);
    if (readFailure && !(readFailure instanceof FileNotFoundFailure)) return Fail(readFailure);
    return Ok(diffOf(before, after));
  }

  /** A change at a path that is neither the workspace's top nor in git's own folder. */
  private changing<F extends FileChangeFailure>(
    floorId: string,
    workspaceId: string,
    path: string,
    act: (root: string, relative: string) => Promise<Result<void, F>>,
  ): Promise<Result<void, FilesFailure | F>> {
    return this.inWorkspace<void, F | InvalidPathFailure>(floorId, workspaceId, path, (root, relative) =>
      relative === '' || touchesGit(relative)
        ? Promise.resolve(Fail(new InvalidPathFailure(path)))
        : act(root, relative),
    );
  }

  private async inWorkspace<T, F extends FileChangeFailure = FileFailure>(
    floorId: string,
    workspaceId: string,
    path: string | undefined,
    act: (root: string, relative: string) => Promise<Result<T, F>>,
  ): Promise<Result<T, FilesFailure | F>> {
    const [relative, pathFailure] = relativePath(path);
    if (pathFailure) return Fail(pathFailure);
    const [located, failure] = await this.locate(floorId, workspaceId);
    if (failure) return Fail(failure);
    return act(located.workspace.path, relative);
  }

  private async locate(floorId: string, workspaceId: string): Promise<Result<Located, FilesFailure>> {
    const [floor, failure] = await this.floor(floorId);
    if (failure) return Fail(failure);
    if (workspaceId === FLOOR_WORKSPACE) return Ok({ floor, workspace: floorWorkspace(floor) });
    const task = this.ownTasks(floor.id).find((candidate) => candidate.id === workspaceId);
    if (!task) return Fail(new WorkspaceNotFoundFailure(workspaceId));
    return Ok({ floor, workspace: ownWorkspace(task), ...(task.copy ? { copy: task.copy } : {}) });
  }

  private async floor(floorId: string): Promise<Result<Floor, FloorNotFoundFailure | StorageFailure>> {
    const [floor, failure] = await this.floors.get(floorId);
    if (failure) return Fail(failure);
    return floor ? Ok(floor) : Fail(new FloorNotFoundFailure(floorId));
  }

  /** The floor's tasks that work in a folder of their own: a worktree or a copy. */
  private ownTasks(floorId: string): Task[] {
    return this.tasks.all().filter((task) => task.floorId === floorId && ownFolder(task) !== undefined);
  }
}

function floorWorkspace(floor: Floor): Workspace {
  return { id: FLOOR_WORKSPACE, kind: 'floor', name: floor.name, path: floor.path };
}

function ownWorkspace(task: Task): Workspace {
  if (task.worktree) {
    return { id: task.id, kind: 'worktree', name: task.title, path: task.worktree.path, branch: task.worktree.branch };
  }
  return { id: task.id, kind: 'copy', name: task.title, path: String(ownFolder(task)) };
}

function usesGit({ floor, workspace }: Located): boolean {
  return workspace.kind === 'worktree' || floor.git !== undefined;
}

function artifacts(files: readonly TaskArtifact[], workspaceId: string | undefined): TaskArtifacts {
  return {
    ...(workspaceId ? { workspaceId } : {}),
    files: files.slice(0, MAX_ARTIFACTS),
    truncated: files.length > MAX_ARTIFACTS,
  };
}
