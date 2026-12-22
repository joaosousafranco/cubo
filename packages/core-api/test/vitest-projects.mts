import { globSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import swc from 'unplugin-swc';
import type { TestProjectInlineConfiguration, ViteUserConfig } from 'vitest/config';
import { BaseSequencer, type TestSpecification } from 'vitest/node';

const PACKAGE_DIRECTORY = resolve(import.meta.dirname, '..');

const UNIT_TEST_FILES = ['src/**/*.unit.test.ts'];

// Suites that drive this computer's real Chrome: one launch costs seconds, and they skip where there
// is no Chrome, so coverage never relies on them. They run apart: npm run test:chrome
const CHROME_TEST_FILES = ['src/**/*.chrome.*.test.ts'];

// Importing the whole module graph again for every test file took a share of each file's time, so
// test files share their worker's modules (`isolate: false`). A file that mocks a module itself
// needs a fresh module graph for its mock to apply, so it keeps its own: mock through IoC
// overrides instead, and a file costs milliseconds, not seconds.
const OWN_MODULES =
  /\bvi\s*\.\s*(mock|doMock|unmock|doUnmock|hoisted|resetModules|importActual|importMock|mockObject)\b/;

const filesMatching = (patterns: string[], pattern: RegExp): string[] =>
  globSync(patterns, { cwd: PACKAGE_DIRECTORY }).filter((file) =>
    pattern.test(readFileSync(join(PACKAGE_DIRECTORY, file), 'utf8')),
  );

export const unitProjects = (): TestProjectInlineConfiguration[] => {
  const chromeFiles = globSync(CHROME_TEST_FILES, { cwd: PACKAGE_DIRECTORY });
  const ownModules = filesMatching(UNIT_TEST_FILES, OWN_MODULES).filter(
    (file) => !chromeFiles.includes(file),
  );
  const test = {
    globals: true,
    environment: 'node',
    setupFiles: ['./test/test.setup.ts'],
    // A spy a test puts on a provider must not outlive it
    restoreMocks: true,
  } as const;

  return [
    {
      extends: true,
      test: {
        ...test,
        name: 'unit',
        setupFiles: ['./test/test.setup.ts', './test/shared-modules.setup.ts'],
        include: UNIT_TEST_FILES,
        exclude: [...CHROME_TEST_FILES, ...ownModules],
        isolate: false,
      },
    },
    ...(ownModules.length > 0
      ? [
          {
            extends: true as const,
            test: {
              ...test,
              name: 'unit-own-modules',
              include: ownModules,
            },
          },
        ]
      : []),
  ];
};

export const chromeProjects = (): TestProjectInlineConfiguration[] => [
  {
    extends: true,
    test: {
      globals: true,
      environment: 'node',
      setupFiles: ['./test/test.setup.ts', './test/chrome.setup.ts'],
      globalSetup: ['./test/chrome.global-setup.ts'],
      restoreMocks: true,
      name: 'chrome',
      include: CHROME_TEST_FILES,
    },
  },
];

// Vitest queues one project after another and the slowest files of each first. The run starts with
// the files that keep their own modules (the slowest to import), then the shared ones.
const PROJECT_ORDER = ['unit-own-modules', 'unit'];

class ProjectOrderSequencer extends BaseSequencer {
  override async sort(files: TestSpecification[]): Promise<TestSpecification[]> {
    const rank = (file: TestSpecification) => PROJECT_ORDER.indexOf(file.project.name);
    return (await super.sort(files)).sort((a, b) => rank(a) - rank(b));
  }
}

export const runOrder = { sequencer: ProjectOrderSequencer };

export const baseConfig: ViteUserConfig = {
  esbuild: false,
  oxc: false,
  plugins: [swc.vite()],
  resolve: {
    alias: [
      {
        find: /^@cubo\/contract\/(.*)$/,
        replacement: fileURLToPath(new URL('../../contract/src/$1', import.meta.url)),
      },
    ],
  },
  ssr: {
    noExternal: [/@jsfsi-core\/.*/],
  },
};
