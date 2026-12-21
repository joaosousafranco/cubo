#!/usr/bin/env node
// The size of each desktop package in a folder (by default packages/desktop/release, where `npm run package` writes
// them). Each artifact has its own budget key, desktop.<kind>-<arch>.bytes; the release workflow checks the ones its
// machine built. Usage: node scripts/perf/desktop-artifacts.mjs [folder]
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { ROOT } from './lib/office.mjs';
import { mb, runWhenMain, table } from './lib/report.mjs';

export const RELEASE = join(ROOT, 'packages/desktop/release');

/** Each artifact electron-builder.yml names, and its budget key. */
const ARTIFACTS = {
  'Cubo-mac-arm64.dmg': 'desktop.dmg-arm64.bytes',
  'Cubo-mac-x64.dmg': 'desktop.dmg-x64.bytes',
  'Cubo-windows-x64-setup.exe': 'desktop.exe-x64.bytes',
  'Cubo-linux-x86_64.AppImage': 'desktop.appimage-x64.bytes',
  'Cubo-linux-amd64.deb': 'desktop.deb-x64.bytes',
  'Cubo-linux-x86_64.rpm': 'desktop.rpm-x64.bytes',
};

export async function measure(args = []) {
  const folder = resolve(args.find((arg) => !arg.startsWith('--')) ?? RELEASE);
  const found = existsSync(folder)
    ? Object.entries(ARTIFACTS)
        .filter(([name]) => existsSync(join(folder, name)))
        .map(([name, key]) => ({ name, key, bytes: statSync(join(folder, name)).size }))
    : [];
  const unknown = existsSync(folder)
    ? readdirSync(folder).filter(
        (name) => /\.(dmg|exe|AppImage|deb|rpm)$/.test(name) && !(name in ARTIFACTS),
      )
    : [];
  if (unknown.length > 0) {
    throw new Error(
      `Packages with no budget key: ${unknown.join(', ')}. Add them to ARTIFACTS and budgets.json.`,
    );
  }
  return {
    metrics: Object.fromEntries(found.map((artifact) => [artifact.key, artifact.bytes])),
    lines:
      found.length > 0
        ? [
            `Desktop packages in ${folder}:`,
            ...table(
              ['package', 'size'],
              found.map((each) => [each.name, mb(each.bytes)]),
            ),
          ]
        : [`No desktop packages in ${folder}: build them with npm run package.`],
  };
}

await runWhenMain(import.meta.url, measure);
