import { MAX_PREFERENCE } from '@cubo/contract/kernel/Preferences';
import { RUN_MODES } from '@cubo/contract/kernel/RunMode';
import { TEAMWORK_MODES } from '@cubo/contract/kernel/Teamwork';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import { MAX_WORKING_LIMIT, type OfficeSettings } from '../../domain/models/OfficeSettings';
import type { StorageFailure } from '../../domain/models/StorageFailure';
import type { SettingsStore } from '../../domain/ports/SettingsStore';
import { JsonFile } from '../json-file/JsonFile';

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

@Injectable()
export class JsonSettingsStore implements SettingsStore {
  private readonly file: JsonFile;

  constructor(folder: OfficeDataFolder) {
    this.file = new JsonFile(folder.globalPath('settings.json'));
  }

  async load(): Promise<Result<Partial<OfficeSettings> | undefined, StorageFailure>> {
    const [content, failure] = await this.file.read();
    if (failure) return Fail(failure);
    const parsed = STORED_SETTINGS.safeParse(content);
    return Ok(parsed.success ? parsed.data : undefined);
  }

  save(settings: OfficeSettings): Promise<Result<void, StorageFailure>> {
    return this.file.write(settings);
  }
}
