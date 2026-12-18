import { parseConfig } from '@jsfsi-core/ts-crossplatform';
import { ConfigModule, registerAs } from '@nestjs/config';
import { z } from 'zod';

export const OFFICE_CONFIG_TOKEN = 'office-config';

const Flag = z.enum(['true', 'false']).transform((value) => value === 'true');

/**
 * What the office needs beyond the app keys: where its data lives, where it listens, and how it was started.
 * `main.ts` writes these from the command line and the environment before the module boots, so the same schema
 * checks both. CUBO_DATA_DIR holds every JSON file, transcript, copy and checkpoint; CUBO_HOST other than a
 * loopback address allows remote access; CUBO_DEV serves the console from Vite instead of the built files;
 * CUBO_OPEN opens the browser once the office listens.
 */
export const OfficeConfigSchema = z.object({
  CUBO_DATA_DIR: z.string().min(1),
  CUBO_HOST: z.string().min(1),
  CUBO_DEV: Flag,
  CUBO_OPEN: Flag,
});

export type OfficeConfig = z.infer<typeof OfficeConfigSchema>;

export const configOfficeModuleSetup = () =>
  ConfigModule.forRoot({
    ignoreEnvFile: true,
    isGlobal: true,
    expandVariables: true,
    cache: false,
    load: [registerAs(OFFICE_CONFIG_TOKEN, () => parseConfig(OfficeConfigSchema))],
  });
