import { mkdir, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { Attachment } from '@cubo/contract/kernel/Attachments';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import { StorageFailure } from '../../domain/models/StorageFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StoredIds } from '../../domain/models/StoredIds';
import type { TaskPlace } from '../../domain/models/TaskPlace';
import { WorkspaceFailure } from '../../domain/models/WorkspaceFailure';
import type { AttachmentStore } from '../../domain/ports/AttachmentStore';
import { JsonFile } from '../../repositories/json-file/JsonFile';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeIgnoreFile } from '../office-ignore-file/OfficeIgnoreFile';

const STAGING = ['.cubo', 'attachments'];
const KEPT = z.array(z.object({ name: z.string(), mediaType: z.string(), data: z.string() }));

/**
 * Kept attachments in a private JSON file in each task's folder on its floor, so a queued task keeps them across
 * restarts. Files for an agent go in `.cubo/attachments` in its folder, which ignores itself in git, leaving the rest of `.cubo`
 * (apps) to the project.
 */
@Injectable()
export class FileAttachmentStore implements AttachmentStore {
  constructor(
    private readonly folder: OfficeDataFolder,
    private readonly ids: StoredIds,
    private readonly ignoreFile: OfficeIgnoreFile,
  ) {}

  async keep(
    place: TaskPlace,
    attachments: readonly Attachment[],
  ): Promise<Result<void, StorageFailure>> {
    if (attachments.length === 0) return Ok(undefined);
    const path = this.pathOf(place);
    if (!path)
      return Fail(
        new StorageFailure(new Error(`Invalid task place: ${place.floorId}/${place.taskId}`)),
      );
    return new JsonFile(path).write([...(await this.read(path)), ...attachments]);
  }

  async take(place: TaskPlace): Promise<readonly Attachment[]> {
    const path = this.pathOf(place);
    if (!path) return [];
    const kept = await this.read(path);
    if (kept.length > 0) await new JsonFile(path).remove();
    return kept;
  }

  async discard(place: TaskPlace): Promise<void> {
    const path = this.pathOf(place);
    if (path) await new JsonFile(path).remove();
  }

  async stage(
    folder: string,
    attachments: readonly Attachment[],
  ): Promise<Result<readonly string[], WorkspaceFailure>> {
    try {
      const staging = join(folder, ...STAGING);
      await mkdir(staging, { recursive: true });
      await writeFile(join(staging, '.gitignore'), '*\n');
      // Earlier versions wrote `.cubo/.gitignore` as `*`, which hid the apps there too.
      await this.ignoreFile.replaceOld(folder);
      const taken = new Set<string>();
      const paths: string[] = [];
      for (const attachment of attachments) {
        const name = this.uniqueName(this.fileName(attachment.name), taken);
        await writeFile(join(staging, name), Buffer.from(attachment.data, 'base64'));
        paths.push([...STAGING, name].join('/'));
      }
      return Ok(paths);
    } catch (error) {
      return Fail(new WorkspaceFailure(`Could not save the attachments: ${String(error)}`));
    }
  }

  private pathOf(place: TaskPlace): string | undefined {
    return this.ids.isSafePlace(place)
      ? this.folder.floorPath(place.floorId, 'tasks', place.taskId, 'attachments.json')
      : undefined;
  }

  private async read(path: string): Promise<readonly Attachment[]> {
    const [content] = await new JsonFile(path).read();
    const parsed = KEPT.safeParse(content);
    return parsed.success ? parsed.data : [];
  }

  /** Only the last part of the name, without anything a file system would refuse. */
  private fileName(name: string): string {
    const plain = [...basename(name.replace(/\\/g, '/'))]
      .map((char) => (char.charCodeAt(0) < 32 || '<>:"|?*'.includes(char) ? '_' : char))
      .join('')
      .trim();
    return plain && plain !== '.' && plain !== '..' ? plain : 'attachment';
  }

  /** A message may carry two files of one name: the second becomes `name-2.ext`. */
  private uniqueName(name: string, taken: Set<string>): string {
    const dot = name.lastIndexOf('.');
    const [stem, extension] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
    let candidate = name;
    for (let count = 2; taken.has(candidate.toLowerCase()); count += 1)
      candidate = `${stem}-${count}${extension}`;
    taken.add(candidate.toLowerCase());
    return candidate;
  }
}
