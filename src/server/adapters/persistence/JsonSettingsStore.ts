import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { z } from 'zod';

import { MAX_PREFERENCE } from '#shared/kernel/Preferences';
import { RUN_MODES } from '#shared/kernel/RunMode';
import { TEAMWORK_MODES } from '#shared/kernel/Teamwork';

import { MAX_WORKING_LIMIT, type OfficeSettings } from '../../domain/models/office/OfficeSettings';
import type { StorageFailure } from '../../domain/models/shared/failures/StorageFailure';
import type { SettingsStore } from '../../domain/ports/SettingsStore';
import { JsonFileWriter, readJson } from './JsonFile';

const preference = z.string().max(MAX_PREFERENCE).optional();
const limit = z.object({ enabled: z.boolean(), tokens: z.number().int() });

const STORED_SETTINGS = z
  .object({
    maxWorking: z.number().int().min(1).max(MAX_WORKING_LIMIT),
    autoHire: z.boolean(),
    defaultRunMode: z.enum(RUN_MODES),
    officeHarnessId: z.string().min(1),
    teamwork: z.enum(TEAMWORK_MODES),
    finishOnItsOwn: z.boolean(),
    compaction: z.object({ betweenTurns: limit, midTurn: limit }),
    preferences: z.object({
      lastFloor: preference,
      elevator: preference,
      theme: preference,
      language: preference,
      floorLook: preference,
    }),
  })
  .partial();

export class JsonSettingsStore implements SettingsStore {
  private readonly writer: JsonFileWriter;

  constructor(private readonly path: string) {
    this.writer = new JsonFileWriter(path);
  }

  async load(): Promise<Result<Partial<OfficeSettings> | undefined, StorageFailure>> {
    const [content, failure] = await readJson(this.path);
    if (failure) return Fail(failure);
    const parsed = STORED_SETTINGS.safeParse(content);
    return Ok(parsed.success ? parsed.data : undefined);
  }

  save(settings: OfficeSettings): Promise<Result<void, StorageFailure>> {
    return this.writer.write(settings);
  }
}
