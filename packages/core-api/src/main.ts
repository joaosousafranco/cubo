#!/usr/bin/env node
import 'reflect-metadata';

import { createApp } from '@jsfsi-core/ts-nestjs';
import { ConsoleLogger, type LogLevel } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

import { NodeRuntime } from './adapters/node-runtime/NodeRuntime';
import { AppModule } from './app/app.module';
import { AppFactory, type OfficeProcess } from './app/app-factory/AppFactory';
import { StartupEnvironment } from './app/startup-options/StartupEnvironment';
import { StartupOptions } from './app/startup-options/StartupOptions';

const LOG_LEVELS: readonly LogLevel[] = ['log', 'error', 'warn', 'debug', 'verbose', 'fatal'];

/** Nest's own lines at the levels the office asked for: by default only warnings and errors, so the person sees Cubo's. */
function loggerFor(levels: string): ConsoleLogger {
  const logLevels = levels
    .split(',')
    .flatMap((name) => LOG_LEVELS.filter((level) => level === name.trim()));
  return new ConsoleLogger({ logLevels });
}

const office: OfficeProcess = {
  on: (event, listener) => process.on(event, listener),
  exit: (code) => process.exit(code),
  say: (text) => void process.stdout.write(`${text}\n`),
  complain: (text) => void process.stderr.write(`${text}\n`),
};

new NodeRuntime().forgetElectronMarker();
// Started by the desktop app: until the office listens there is nothing to stop cleanly, so letting go of the
// channel just exits; AppFactory stops the office cleanly on it once it runs.
if (process.send && !process.connected) process.exit(0);
const exitOnRelease = (): void => process.exit(0);
if (process.send) process.on('disconnect', exitOnRelease);

const options = new StartupOptions().parse(process.argv.slice(2), process.env);
if ('message' in options) {
  office.complain(`${options.message}\n\n${StartupOptions.USAGE}`);
  process.exit(2);
} else if (options.help) {
  office.say(StartupOptions.USAGE);
} else {
  const environment = new StartupEnvironment().of(options);
  Object.assign(process.env, environment);
  void new AppFactory(NestFactory, createApp, office)
    .start({ appModule: AppModule, logger: loggerFor(environment.LOG_LEVELS) })
    .then(() => process.off('disconnect', exitOnRelease));
}
