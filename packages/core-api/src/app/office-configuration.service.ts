import { parseConfig } from '@jsfsi-core/ts-crossplatform';
import { ConfigModule, registerAs } from '@nestjs/config';
import { z } from 'zod';

export const OFFICE_CONFIG_TOKEN = 'office-config';

const Flag = z.enum(['true', 'false']).transform((value) => value === 'true');

/** An origin written exactly as a browser sends it: scheme, host and a port when not the default, nothing after. */
const ExactOrigin = z
  .string()
  .refine((value) => URL.canParse(value) && new URL(value).origin === value, {
    message: 'must be an exact origin such as https://office.example',
  });

/** A comma-separated list of exact origins; nothing set means none. */
const OriginList = z
  .string()
  .default('')
  .transform((value) =>
    value
      .split(',')
      .map((each) => each.trim())
      .filter((each) => each !== ''),
  )
  .pipe(z.array(ExactOrigin));

/**
 * What the office needs beyond the app keys: where its data lives, where it listens, and how it was started.
 * `main.ts` writes these from the command line and the environment before the module boots, so the same schema
 * checks both. CUBO_DATA_DIR holds every JSON file, transcript, copy and checkpoint; CUBO_HOST other than a
 * loopback address allows remote access; CUBO_DEV serves the console from Vite instead of the built files;
 * CUBO_OPEN opens the browser once the office listens; CUBO_ORIGINS lists, comma-separated and exact, the extra
 * origins the console may be served from when the office listens for remote access (a proxy, another name, `https://`);
 * CUBO_REMOTE_EVENTS, with remote access on, lets event senders on other computers in (only for sources that sign).
 */
export const OfficeConfigSchema = z.object({
  CUBO_DATA_DIR: z.string().min(1),
  CUBO_HOST: z.string().min(1),
  CUBO_DEV: Flag,
  CUBO_OPEN: Flag,
  CUBO_ORIGINS: OriginList,
  CUBO_REMOTE_EVENTS: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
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
