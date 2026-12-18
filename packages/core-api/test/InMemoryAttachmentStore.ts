import type { Attachment } from '@cubo/contract/kernel/Attachments';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { StorageFailure } from '../src/domain/models/StorageFailure';
import { WorkspaceFailure } from '../src/domain/models/WorkspaceFailure';
import type { AttachmentStore } from '../src/domain/ports/AttachmentStore';

/** Kept attachments in memory; staged files are only remembered, as `<folder>/.cubo/attachments/<name>`. */
export class InMemoryAttachmentStore implements AttachmentStore {
  readonly staged: { readonly folder: string; readonly names: readonly string[] }[] = [];
  private readonly kept = new Map<string, readonly Attachment[]>();
  private failing: 'keep' | 'stage' | undefined;

  failOn(step: 'keep' | 'stage'): void {
    this.failing = step;
  }

  keptFor(taskId: string): readonly Attachment[] {
    return this.kept.get(taskId) ?? [];
  }

  async keep(
    taskId: string,
    attachments: readonly Attachment[],
  ): Promise<Result<void, StorageFailure>> {
    if (this.failing === 'keep') return Fail(new StorageFailure(new Error('disk full')));
    if (attachments.length > 0) this.kept.set(taskId, [...this.keptFor(taskId), ...attachments]);
    return Ok(undefined);
  }

  async take(taskId: string): Promise<readonly Attachment[]> {
    const attachments = this.keptFor(taskId);
    this.kept.delete(taskId);
    return attachments;
  }

  async discard(taskId: string): Promise<void> {
    this.kept.delete(taskId);
  }

  async stage(
    folder: string,
    attachments: readonly Attachment[],
  ): Promise<Result<readonly string[], WorkspaceFailure>> {
    if (this.failing === 'stage')
      return Fail(new WorkspaceFailure('Could not save the attachments: disk full'));
    const names = attachments.map((each) => each.name);
    this.staged.push({ folder, names });
    return Ok(names.map((name) => `.cubo/attachments/${name}`));
  }
}
