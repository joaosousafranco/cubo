import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorsRepository } from '../../../repositories/floors-repository/FloorsRepository';
import type { FileExistsFailure } from '../../models/FileExistsFailure';
import { FileNotFoundFailure } from '../../models/FileNotFoundFailure';
import { FileNotReadableFailure } from '../../models/FileNotReadableFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import {
  type ChangeKind,
  type FileChange,
  type FileContent,
  type FileDiff,
  Files,
  FLOOR_WORKSPACE,
  type Listing,
  MAX_ARTIFACTS,
  type RawFile,
  type TaskArtifact,
  type TaskArtifacts,
  type Workspace,
} from '../../models/Files';
import type { Floor } from '../../models/Floor';
import { FloorNotFoundFailure } from '../../models/FloorNotFoundFailure';
import { InvalidPathFailure } from '../../models/InvalidPathFailure';
import type { StorageFailure } from '../../models/StorageFailure';
import type { Task } from '../../models/Task';
import type { TaskCopy } from '../../models/TaskCopy';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskLifecycle } from '../../models/TaskLifecycle';
import { TaskNotFoundFailure } from '../../models/TaskNotFoundFailure';
import { WorkspaceFailure } from '../../models/WorkspaceFailure';
import { WorkspaceNotFoundFailure } from '../../models/WorkspaceNotFoundFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FileOpener } from '../../ports/FileOpener';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { type CommitPath, GitChanges } from '../../ports/GitChanges';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FolderInspector } from '../../ports/System';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskCopies } from '../../ports/TaskCopies';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import {
  type FileChangeFailure,
  type FileFailure,
  WorkspaceFiles,
} from '../../ports/WorkspaceFiles';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../task-journal/TaskJournal';

export type FilesFailure =
  | FloorNotFoundFailure
  | WorkspaceNotFoundFailure
  | StorageFailure
  | InvalidPathFailure
  | FileNotFoundFailure
  | FileNotReadableFailure;

export type FileChangesFailure = FilesFailure | FileExistsFailure;

/** The most files a search shows. */
export const MAX_FOUND = 20;

export type FoundFiles = { readonly paths: readonly string[]; readonly truncated: boolean };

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
@Injectable()
export class FilesService {
  constructor(
    private readonly floors: FloorsRepository,
    private readonly tasks: TaskJournal,
    private readonly files: WorkspaceFiles,
    private readonly git: GitChanges,
    private readonly opener: FileOpener,
    private readonly copies: TaskCopies,
    private readonly taskLifecycle: TaskLifecycle,
    private readonly fileRules: Files,
    private readonly folders: FolderInspector,
  ) {}

  /** The floor's folder, then the worktree or copy of each of its open tasks. */
  async workspaces(
    floorId: string,
  ): Promise<Result<readonly Workspace[], FloorNotFoundFailure | StorageFailure>> {
    const [floor, failure] = await this.floor(floorId);
    if (failure) return Fail(failure);
    const own = this.ownTasks(floor.id)
      .filter((task) => this.taskLifecycle.isOpen(task))
      .map((task) => this.ownWorkspace(task));
    return Ok([this.floorWorkspace(floor), ...own]);
  }

  async list(
    floorId: string,
    workspaceId: string,
    path: string | undefined,
  ): Promise<Result<Listing, FilesFailure>> {
    return this.inWorkspace(floorId, workspaceId, path, (root, relative) =>
      this.files.list(root, relative),
    );
  }

  /** A file's text. Git's own folder is not read, by its name or by a link into it. */
  async read(
    floorId: string,
    workspaceId: string,
    path: string | undefined,
  ): Promise<Result<FileContent, FilesFailure>> {
    return this.inWorkspace(floorId, workspaceId, path, async (root, relative) => {
      const [resolved, failure] = await this.outsideGit(root, relative);
      if (failure) return Fail(failure);
      return this.files.read(root, resolved);
    });
  }

  /**
   * A file opened once, for the browser to show it as it is. What is sent comes from what was opened: the path is not read
   * again. The caller closes it.
   */
  async raw(
    floorId: string,
    workspaceId: string,
    path: string | undefined,
  ): Promise<Result<RawFile, FilesFailure>> {
    return this.inWorkspace(floorId, workspaceId, path, async (root, relative) => {
      const [resolved, failure] = await this.outsideGit(root, relative);
      if (failure) return Fail(failure);
      const [file, openFailure] = await this.files.openRaw(root, resolved);
      if (openFailure) return Fail(openFailure);
      // Where the opened file really is, checked again: a swap between the first look and the open must not reach .git.
      if (this.touchesGit(file.path)) {
        await file.close();
        return Fail(new FileNotReadableFailure(relative));
      }
      return Ok(file);
    });
  }

  /** The files in the floor's folder whose path holds every word of a search: none for an empty search. */
  async find(
    floorId: string,
    query: string | undefined,
  ): Promise<Result<FoundFiles, FilesFailure>> {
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
    return this.changing(floorId, workspaceId, path, (root, relative) =>
      this.files.create(root, relative, kind),
    );
  }

  /** A text file's new text. */
  async write(
    floorId: string,
    workspaceId: string,
    path: string,
    text: string,
  ): Promise<Result<void, FilesFailure>> {
    return this.changing(floorId, workspaceId, path, (root, relative) =>
      this.files.write(root, relative, text),
    );
  }

  /** A file or folder renamed or moved to a free path in the same workspace. */
  async move(
    floorId: string,
    workspaceId: string,
    from: string,
    to: string,
  ): Promise<Result<void, FileChangesFailure>> {
    const [target, failure] = this.fileRules.relativePath(to);
    if (failure) return Fail(failure);
    if (target === '' || this.touchesGit(target)) return Fail(new InvalidPathFailure(to));
    return this.changing(floorId, workspaceId, from, (root, relative) =>
      this.files.move(root, relative, target),
    );
  }

  /** A file, or a folder and all it holds, removed. */
  async remove(
    floorId: string,
    workspaceId: string,
    path: string,
  ): Promise<Result<void, FilesFailure>> {
    return this.changing(floorId, workspaceId, path, (root, relative) =>
      this.files.remove(root, relative),
    );
  }

  /** Opens the file in this computer's program for it: of use when the browser runs on the office's computer. */
  async open(
    floorId: string,
    workspaceId: string,
    path: string | undefined,
  ): Promise<Result<void, FilesFailure>> {
    return this.inWorkspace(floorId, workspaceId, path, async (root, relative) => {
      const [resolved, failure] = await this.outsideGit(root, relative);
      if (failure) return Fail(failure);
      this.opener.open(root, resolved);
      return Ok(undefined);
    });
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
    if (!this.usesGit(located)) return Ok([]);
    return this.git.status(located.workspace.path);
  }

  /**
   * The chosen changes of a git workspace committed with a message, and the commit's short hash. Only paths among the
   * workspace's current changes are committed, and a rename carries its old path; every other change stays as it was.
   */
  async commit(
    floorId: string,
    workspaceId: string,
    paths: readonly string[],
    message: string,
  ): Promise<Result<string, FilesFailure | WorkspaceFailure>> {
    const [located, failure] = await this.locate(floorId, workspaceId);
    if (failure) return Fail(failure);
    if (located.copy)
      return Fail(
        new WorkspaceFailure('A copy is not a git repository, so nothing can be committed in it.'),
      );
    if (!this.usesGit(located))
      return Fail(
        new WorkspaceFailure(
          'This folder is not a git repository, so nothing can be committed in it.',
        ),
      );
    const root = located.workspace.path;
    const [changes, statusFailure] = await this.git.status(root);
    if (statusFailure) return Fail(statusFailure);
    const chosen: CommitPath[] = [];
    for (const raw of paths) {
      const [path, pathFailure] = this.fileRules.relativePath(raw);
      if (pathFailure) return Fail(pathFailure);
      const change = changes.find((candidate) => candidate.path === path);
      if (!change || this.touchesGit(path)) return Fail(new InvalidPathFailure(raw));
      if (!chosen.some((known) => known.path === path))
        chosen.push({ path, ...(change.from ? { from: change.from } : {}) });
    }
    return this.git.commit(root, chosen, message);
  }

  /** A file as its last commit (or a copy's base) has it and as it is now. */
  async diff(
    floorId: string,
    workspaceId: string,
    path: string | undefined,
  ): Promise<Result<FileDiff, FilesFailure | WorkspaceFailure>> {
    const [relative, pathFailure] = this.fileRules.relativePath(path);
    if (pathFailure) return Fail(pathFailure);
    const [located, failure] = await this.locate(floorId, workspaceId);
    if (failure) return Fail(failure);
    if (!located.copy && !this.usesGit(located)) return Ok({ kind: 'none' });
    const [before, gitFailure] = located.copy
      ? await this.copies.atBase(located.copy, relative)
      : await this.git.original(located.workspace.path, relative);
    if (gitFailure) return Fail(gitFailure);
    const [after, readFailure] = await this.files.read(located.workspace.path, relative);
    if (readFailure && !(readFailure instanceof FileNotFoundFailure)) return Fail(readFailure);
    return Ok(this.fileRules.diffOf(before, after));
  }

  /**
   * What the task made or changed. A task in a worktree: what its branch changed since it left the base branch, read
   * from the repository once the worktree is gone. A task in a copy: what it changed since the copy's base. When git or
   * the copy cannot be read, the list says it is not known (`known: false`) rather than that nothing changed. A task in the floor's folder: the files changed since it started. A sub-task's work is its task's.
   */
  async taskFiles(
    taskId: string,
  ): Promise<Result<TaskArtifacts, FilesFailure | TaskNotFoundFailure>> {
    const found = this.tasks.get(taskId);
    if (!found) return Fail(new TaskNotFoundFailure(taskId));
    const task = (found.parentTaskId && this.tasks.get(found.parentTaskId)) || found;
    const [floor, failure] = await this.floor(task.floorId);
    if (failure) return Fail(failure);
    if (task.copy) {
      const [changed] = await this.copies.changes(task.copy);
      return Ok(changed ? this.artifacts(changed, task.id) : this.unknown());
    }
    if (!task.worktree) {
      const [changed, scanFailure] = await this.files.changedSince(
        floor.path,
        found.createdAt,
        MAX_ARTIFACTS,
      );
      if (scanFailure) return Fail(scanFailure);
      return Ok({
        workspaceId: FLOOR_WORKSPACE,
        files: changed.paths.map((path): TaskArtifact => ({ path, change: 'changed' })),
        truncated: changed.truncated,
      });
    }
    const [inWorktree] = await this.git.sinceBase(task.worktree.path, floor.git?.baseBranch);
    if (inWorktree) return Ok(this.artifacts(inWorktree, task.id));
    // What the branch committed stands for the work only once the worktree is gone: a worktree still there that cannot be
    // read may hold work nobody committed, so the list is not known.
    if ((await this.folders.access(task.worktree.path)) !== 'missing') return Ok(this.unknown());
    const [committed] = await this.git.sinceBase(
      task.worktree.repository,
      floor.git?.baseBranch,
      task.worktree.branch,
    );
    return Ok(committed ? this.artifacts(committed, undefined) : this.unknown());
  }

  /**
   * A file of a task's work as it was where the work began and as it is now: since its branch left the base in a worktree,
   * since its base in a copy, the whole file in the floor's folder. A sub-task's work is its task's.
   */
  async taskDiff(
    taskId: string,
    path: string | undefined,
  ): Promise<Result<FileDiff, FilesFailure | TaskNotFoundFailure | WorkspaceFailure>> {
    const [relative, pathFailure] = this.fileRules.relativePath(path);
    if (pathFailure) return Fail(pathFailure);
    const found = this.tasks.get(taskId);
    if (!found) return Fail(new TaskNotFoundFailure(taskId));
    const task = (found.parentTaskId && this.tasks.get(found.parentTaskId)) || found;
    const [floor, failure] = await this.floor(task.floorId);
    if (failure) return Fail(failure);
    let before: FileContent | undefined;
    if (task.worktree) {
      const [original, gitFailure] = await this.git.atBase(
        task.worktree.path,
        floor.git?.baseBranch,
        relative,
      );
      if (gitFailure) return Fail(gitFailure);
      before = original;
    }
    if (task.copy) {
      const [original, copyFailure] = await this.copies.atBase(task.copy, relative);
      if (copyFailure) return Fail(copyFailure);
      before = original;
    }
    const [after, readFailure] = await this.files.read(
      this.taskLifecycle.ownFolder(task) ?? floor.path,
      relative,
    );
    if (readFailure && !(readFailure instanceof FileNotFoundFailure)) return Fail(readFailure);
    return Ok(this.fileRules.diffOf(before, after));
  }

  /** A change at a path that is neither the workspace's top nor in git's own folder. */
  private changing<F extends FileChangeFailure>(
    floorId: string,
    workspaceId: string,
    path: string,
    act: (root: string, relative: string) => Promise<Result<void, F>>,
  ): Promise<Result<void, FilesFailure | F>> {
    return this.inWorkspace<void, F | InvalidPathFailure>(
      floorId,
      workspaceId,
      path,
      (root, relative) =>
        relative === '' || this.touchesGit(relative)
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
    const [relative, pathFailure] = this.fileRules.relativePath(path);
    if (pathFailure) return Fail(pathFailure);
    const [located, failure] = await this.locate(floorId, workspaceId);
    if (failure) return Fail(failure);
    return act(located.workspace.path, relative);
  }

  private async locate(
    floorId: string,
    workspaceId: string,
  ): Promise<Result<Located, FilesFailure>> {
    const [floor, failure] = await this.floor(floorId);
    if (failure) return Fail(failure);
    if (workspaceId === FLOOR_WORKSPACE)
      return Ok({ floor, workspace: this.floorWorkspace(floor) });
    const task = this.ownTasks(floor.id).find((candidate) => candidate.id === workspaceId);
    if (!task) return Fail(new WorkspaceNotFoundFailure(workspaceId));
    return Ok({
      floor,
      workspace: this.ownWorkspace(task),
      ...(task.copy ? { copy: task.copy } : {}),
    });
  }

  private async floor(
    floorId: string,
  ): Promise<Result<Floor, FloorNotFoundFailure | StorageFailure>> {
    const [floor, failure] = await this.floors.get(floorId);
    if (failure) return Fail(failure);
    return floor ? Ok(floor) : Fail(new FloorNotFoundFailure(floorId));
  }

  /** The floor's tasks that work in a folder of their own: a worktree or a copy. */
  private ownTasks(floorId: string): Task[] {
    return this.tasks
      .all()
      .filter(
        (task) => task.floorId === floorId && this.taskLifecycle.ownFolder(task) !== undefined,
      );
  }

  /**
   * A file's real path in the workspace, links followed, once neither the requested path nor where it leads is git's own
   * folder.
   */
  private async outsideGit(
    root: string,
    relative: string,
  ): Promise<Result<string, FileFailure | FileNotReadableFailure>> {
    if (this.touchesGit(relative)) return Fail(new FileNotReadableFailure(relative));
    const [resolved, failure] = await this.files.resolve(root, relative);
    if (failure) return Fail(failure);
    if (this.touchesGit(resolved)) return Fail(new FileNotReadableFailure(relative));
    return Ok(resolved);
  }

  /**
   * Git's own folder: the office never changes what is in it. Case and the trailing dots and spaces Windows drops from
   * a name do not hide it.
   */
  private touchesGit(path: string): boolean {
    return path
      .split(/[/\\]/)
      .some((segment) => segment.replace(/[. ]+$/, '').toLowerCase() === '.git');
  }

  private floorWorkspace(floor: Floor): Workspace {
    return { id: FLOOR_WORKSPACE, kind: 'floor', name: floor.name, path: floor.path };
  }

  private ownWorkspace(task: Task): Workspace {
    if (task.worktree) {
      return {
        id: task.id,
        kind: 'worktree',
        name: task.title,
        path: task.worktree.path,
        branch: task.worktree.branch,
      };
    }
    return {
      id: task.id,
      kind: 'copy',
      name: task.title,
      path: String(this.taskLifecycle.ownFolder(task)),
    };
  }

  private usesGit({ floor, workspace }: Located): boolean {
    return workspace.kind === 'worktree' || floor.git !== undefined;
  }

  /** A list of what the work changed that could not be read. */
  private unknown(): TaskArtifacts {
    return { files: [], truncated: false, known: false };
  }

  private artifacts(
    files: readonly TaskArtifact[],
    workspaceId: string | undefined,
  ): TaskArtifacts {
    return {
      ...(workspaceId ? { workspaceId } : {}),
      files: files.slice(0, MAX_ARTIFACTS),
      truncated: files.length > MAX_ARTIFACTS,
    };
  }
}
