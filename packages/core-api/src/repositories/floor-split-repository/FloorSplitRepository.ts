import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import { StorageFailure } from '../../domain/models/StorageFailure';
import type { Identified, Repository } from '../../domain/ports/Repository';
import { JsonFile } from '../json-file/JsonFile';
import type { FloorDataFiles, FloorRecords } from './FloorDataFiles';

type Loaded<T> = {
  readonly files: Map<string, JsonFile>;
  readonly index: Map<string, { path: string; item: T }>;
  readonly damaged: Set<string>;
  /** The files that held more than one copy of a record when loaded (a move cut short), by the record's id. */
  readonly copies: Map<string, Set<string>>;
};

/**
 * A repository whose records live in one file per floor (`floors/<floorId>/<fileName>`) and, when it has one, a global
 * file (`global/<fileName>`); each record goes to the file of the place it belongs to.
 */
export abstract class FloorSplitRepository<T extends Identified>
  implements Repository<T>, FloorRecords
{
  private loading: Promise<Loaded<T>> | undefined;

  constructor(
    private readonly folder: OfficeDataFolder,
    private readonly floorFiles: FloorDataFiles,
    private readonly fileName: string,
    private readonly withGlobal: boolean,
  ) {
    floorFiles.register(this);
  }

  /** A floor id, or `undefined` for the global file. */
  protected abstract placeOf(item: T): string | undefined;

  async list(): Promise<Result<readonly T[], StorageFailure>> {
    const loaded = await this.loaded();
    return Ok([...loaded.index.values()].map((entry) => entry.item));
  }

  async get(id: string): Promise<Result<T | undefined, StorageFailure>> {
    const loaded = await this.loaded();
    return Ok(loaded.index.get(id)?.item);
  }

  async save(item: T): Promise<Result<void, StorageFailure>> {
    const loaded = await this.loaded();
    const place = this.placeOf(item);
    // A late save into a floor closed meanwhile is dropped: the floor and its records are gone.
    if (place !== undefined && this.floorFiles.wasRemoved(place)) return Ok(undefined);
    const path = this.pathOf(item);
    if (path === undefined) {
      return Fail(new StorageFailure(new Error(`${this.fileName} has no global file.`)));
    }
    const before = loaded.index.get(item.id);
    if (loaded.damaged.has(path)) return Fail(this.damagedFailure(path));
    loaded.index.set(item.id, { path, item });
    const written = await this.fileAt(loaded, path).write(this.itemsIn(loaded, path));
    if (written[1]) {
      this.rollBack(loaded, item, before);
      return written;
    }
    if (before === undefined || before.path === path) return written;
    return this.fileAt(loaded, before.path).write(this.itemsIn(loaded, before.path));
  }

  /** A save whose write failed leaves the record as it was, unless another save replaced it meanwhile. */
  private rollBack(
    loaded: Loaded<T>,
    item: T,
    before: { path: string; item: T } | undefined,
  ): void {
    if (loaded.index.get(item.id)?.item !== item) return;
    if (before) loaded.index.set(item.id, before);
    else loaded.index.delete(item.id);
  }

  async remove(id: string): Promise<Result<void, StorageFailure>> {
    const loaded = await this.loaded();
    const path = loaded.index.get(id)?.path;
    if (path === undefined) return Ok(undefined);
    loaded.index.delete(id);
    // A copy left in another file by a move cut short goes too, so the record does not come back on the next start.
    const paths = new Set([path, ...(loaded.copies.get(id) ?? [])]);
    loaded.copies.delete(id);
    for (const each of paths) {
      const [, failure] = await this.fileAt(loaded, each).write(this.itemsIn(loaded, each));
      if (failure) return Fail(failure);
    }
    return Ok(undefined);
  }

  async forgetFloor(floorId: string): Promise<void> {
    const loaded = await this.loaded();
    const path = this.folder.floorPath(floorId, this.fileName);
    await loaded.files.get(path)?.settled();
    for (const [id, entry] of loaded.index) {
      if (entry.path === path) loaded.index.delete(id);
    }
    loaded.files.delete(path);
    loaded.damaged.delete(path);
    for (const paths of loaded.copies.values()) paths.delete(path);
  }

  private pathOf(item: T): string | undefined {
    const place = this.placeOf(item);
    if (place !== undefined) return this.folder.floorPath(place, this.fileName);
    return this.withGlobal ? this.folder.globalPath(this.fileName) : undefined;
  }

  private fileAt(loaded: Loaded<T>, path: string): JsonFile {
    let file = loaded.files.get(path);
    if (!file) {
      file = new JsonFile(path);
      loaded.files.set(path, file);
    }
    return file;
  }

  private itemsIn(loaded: Loaded<T>, path: string): T[] {
    return [...loaded.index.values()].filter((entry) => entry.path === path).map((e) => e.item);
  }

  private damagedFailure(path: string): StorageFailure {
    return new StorageFailure(new Error(`${path} is damaged: fix or remove it.`));
  }

  private loaded(): Promise<Loaded<T>> {
    this.loading ??= this.load();
    return this.loading;
  }

  private async load(): Promise<Loaded<T>> {
    const loaded: Loaded<T> = {
      files: new Map(),
      index: new Map(),
      damaged: new Set(),
      copies: new Map(),
    };
    const paths = (await this.floorFiles.floorIds()).map((id) =>
      this.folder.floorPath(id, this.fileName),
    );
    if (this.withGlobal) paths.push(this.folder.globalPath(this.fileName));
    paths.sort();
    const contents = await Promise.all(paths.map((path) => this.loadFile(loaded, path)));
    paths.forEach((path, index) => {
      for (const item of contents[index] ?? []) {
        // A file anyone can edit: an entry that is no record with an id is no record, and the next write leaves it out.
        if (typeof item?.id === 'string') this.index(loaded, path, item);
      }
    });
    return loaded;
  }

  /**
   * Indexes a record read from a file. A record in two files (a move cut short between its two writes) keeps the copy in
   * the file of its place, else the first by path; the next write to the other file leaves its copy out.
   */
  private index(loaded: Loaded<T>, path: string, item: T): void {
    const current = loaded.index.get(item.id);
    if (current) {
      const copies = loaded.copies.get(item.id) ?? new Set([current.path]);
      loaded.copies.set(item.id, copies.add(path));
    }
    const inPlace = (entry: { path: string; item: T }) => this.pathOf(entry.item) === entry.path;
    if (current && (inPlace(current) || !inPlace({ path, item }))) return;
    loaded.index.set(item.id, { path, item });
  }

  private async loadFile(loaded: Loaded<T>, path: string): Promise<T[] | undefined> {
    const file = this.fileAt(loaded, path);
    const [content, failure] = await file.read();
    if (failure || (content !== undefined && !Array.isArray(content))) {
      loaded.damaged.add(path);
      return undefined;
    }
    return content;
  }
}
