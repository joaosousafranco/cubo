import 'reflect-metadata';

import * as path from 'node:path';

import { loadEnvConfig } from '@jsfsi-core/ts-nodejs';

// dotenv prints an "injected env … tip" banner on every load unless told to be quiet.
process.env.DOTENV_CONFIG_QUIET = 'true';
loadEnvConfig({ env: 'test', configPath: path.resolve(__dirname, '../configuration') });
