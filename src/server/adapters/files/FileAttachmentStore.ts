import { mkdir, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';

import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { z } from 'zod';

import type { Attachment } from '#shared/kernel/Attachments';

import { StorageFailure } from '../../domain/models/shared/failures/StorageFailure';
import { WorkspaceFailure } from '../../domain/models/workspace/WorkspaceFailure';
import type { AttachmentStore } from '../../domain/ports/AttachmentStore';
import { JsonFileWriter, readJson, removeFile } from '../persistence/JsonFile';

const SAFE_ID = /^[A-Za-z0-9_-]+$/;
const STAGING = ['.cubo', 'attachments'];
const KEPT = z.array(z.object({ name: z.string(), mediaType: z.string(), data: z.string() }));

/**
 * Kept attachments in a private JSON file per task, so a queued task keeps them across restarts. Files for an agent go in
 * `.cubo/attachments` in its folder, which ignores itself in git.
 */
export class FileAttachmentStore implements AttachmentStore {
  constructor(private readonly directory: string) {}

  async keep(taskId: string, attachments: readonly Attachment[]): Promise<Result<void, StorageFailure>> {
    if (attachments.length === 0) return Ok(undefined);
    const path = this.pathOf(taskId);
    if (!path) return Fail(new StorageFailure(new Error(`Invalid task id: ${taskId}`)));
    return new JsonFileWriter(path).write([...(await this.read(path)), ...attachments]);
  }

  async take(taskId: string): Promise<readonly Attachment[]> {
    const path = this.pathOf(taskId);
    if (!path) return [];
    const kept = await this.read(path);
    if (kept.length > 0) await removeFile(path);
    return kept;
  }

  async discard(taskId: string): Promise<void> {
    const path = this.pathOf(taskId);
    if (path) await removeFile(path);
  }

  async stage(
    folder: string,
    attachments: readonly Attachment[],
  ): Promise<Result<readonly string[], WorkspaceFailure>> {
    const staging = join(folder, ...STAGING);
    try {
      await mkdir(staging, { recursive: true });
      await writeFile(join(folder, STAGING[0]!, '.gitignore'), '*\n');
      const taken = new Set<string>();
      const paths: string[] = [];
      for (const attachment of attachments) {
        const name = uniqueName(fileName(attachment.name), taken);
        await writeFile(join(staging, name), Buffer.from(attachment.data, 'base64'));
        paths.push([...STAGING, name].join('/'));
      }
      return Ok(paths);
    } catch (error) {
      return Fail(new WorkspaceFailure(`Could not save the attachments: ${String(error)}`));
    }
  }

  private pathOf(taskId: string): string | undefined {
    return SAFE_ID.test(taskId) ? join(this.directory, `${taskId}.json`) : undefined;
  }

  private async read(path: string): Promise<readonly Attachment[]> {
    const [content] = await readJson(path);
    const parsed = KEPT.safeParse(content);
    return parsed.success ? parsed.data : [];
  }
}

/** Only the last part of the name, without anything a file system would refuse. */
function fileName(name: string): string {
  const plain = [...basename(name.replace(/\\/g, '/'))]
    .map((char) => (char.charCodeAt(0) < 32 || '<>:"|?*'.includes(char) ? '_' : char))
    .join('')
    .trim();
  return plain && plain !== '.' && plain !== '..' ? plain : 'attachment';
}

/** A message may carry two files of one name: the second becomes `name-2.ext`. */
function uniqueName(name: string, taken: Set<string>): string {
  const dot = name.lastIndexOf('.');
  const [stem, extension] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
  let candidate = name;
  for (let count = 2; taken.has(candidate.toLowerCase()); count += 1) candidate = `${stem}-${count}${extension}`;
  taken.add(candidate.toLowerCase());
  return candidate;
}
