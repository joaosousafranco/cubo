#!/usr/bin/env node
// Checks a packaged Mac app for one CPU: every native file includes it, apart from node-pty's prebuild for the other
// one, each part the office needs is there, and the signature verifies. The Release workflow packages arm64 on an Intel
// machine, where a dependency installed for the machine's own CPU would still give a .dmg, and an app that cannot start
// on the Mac it is for.
// Usage (on macOS, for codesign): node scripts/lib/check-mac-app.mjs <Cubo.app> <arm64|x64>
import { spawnSync } from 'node:child_process';
import {
  closeSync,
  existsSync,
  openSync,
  readdirSync,
  readSync,
  realpathSync,
  statSync,
} from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const USAGE = 'Usage: node scripts/lib/check-mac-app.mjs <Cubo.app> <arm64|x64>';

const CPUS = ['arm64', 'x64'];

/** Mach-O's numbers for the CPUs. */
const CPU_TYPES = { 16777223: 'x64', 16777228: 'arm64' };

const THIN_MAGICS = [0xfeedface, 0xfeedfacf];
const UNIVERSAL_MAGIC = 0xcafebabe;
const UNIVERSAL_64_MAGIC = 0xcafebabf;
/** A Java class file starts as a universal one does, then has its version, 45 or more, where the CPUs are counted. */
const MAX_UNIVERSAL_CPUS = 20;
/** Enough for the header of a universal file of every CPU it may count. */
const HEADER_BYTES = 8 + 32 * MAX_UNIVERSAL_CPUS;

const cpuOf = (type) => CPU_TYPES[type] ?? `cpu ${type}`;

/** The CPUs a file that starts with these bytes is built for, or nothing when it is no Mac program. */
export function archsOf(header) {
  if (header.length < 8) return undefined;
  if (THIN_MAGICS.includes(header.readUInt32LE(0))) return [cpuOf(header.readUInt32LE(4))];
  const magic = header.readUInt32BE(0);
  if (magic !== UNIVERSAL_MAGIC && magic !== UNIVERSAL_64_MAGIC) return undefined;
  const count = header.readUInt32BE(4);
  const size = magic === UNIVERSAL_64_MAGIC ? 32 : 20;
  if (count >= MAX_UNIVERSAL_CPUS || header.length < 8 + size * count) return undefined;
  return Array.from({ length: count }, (_, index) => cpuOf(header.readUInt32BE(8 + size * index)));
}

function headerOf(path) {
  const header = Buffer.alloc(HEADER_BYTES);
  const file = openSync(path, 'r');
  try {
    return header.subarray(0, readSync(file, header, 0, header.length, 0));
  } finally {
    closeSync(file);
  }
}

/** Links are left out: what one points to is read where it is, and nothing outside the app is read. */
function filesIn(folder) {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return filesIn(path);
    return entry.isFile() ? [path] : [];
  });
}

/** Every file in the app, by its path inside it, with the CPUs of the native ones. */
function appFiles(app) {
  return filesIn(app).map((file) => {
    const { mode, size } = statSync(file);
    return {
      path: relative(app, file).split(sep).join('/'),
      archs: archsOf(headerOf(file)),
      executable: (mode & 0o111) !== 0,
      empty: size === 0,
    };
  });
}

/** What the office cannot run without that has no native code. */
const REQUIRED_FILES = [
  { name: "the app's main file", path: 'Contents/Resources/app/dist/src/main.js' },
  {
    name: "the office's server",
    path: 'Contents/Resources/app/node_modules/@cubo/core-api/dist/src/main.js',
  },
  {
    name: "the office's console",
    path: 'Contents/Resources/app/node_modules/@cubo/console/dist/index.html',
  },
];

const HELPERS = ['', ' (GPU)', ' (Plugin)', ' (Renderer)'].map((kind) => {
  const program = `Cubo Helper${kind}`;
  const escaped = program.replace(/[()]/g, '\\$&');
  return {
    name: `the ${program} program`,
    at: new RegExp(`^Contents/Frameworks/${escaped}\\.app/Contents/MacOS/${escaped}$`),
    runs: true,
  };
});

/** onnxruntime-node publishes no Intel Mac files: an x64 app has its arm64 ones only, and no voice input. */
const noIntelOnnx = (parts) =>
  `Voice input does not work in the x64 app, which has no Intel Mac copy of ${parts.join(' and ')}.`;
const ARM64_ONNX = '/node_modules/onnxruntime-node/bin/napi-v6/darwin/arm64/';

/** What the office cannot run without, and where it is in the app. */
function requiredParts(cpu) {
  const inModules = (path) => new RegExp(`^Contents/Resources/app/(.*/)?node_modules/${path}$`);
  const onnx = `onnxruntime-node/bin/napi-v6/darwin/${cpu}`;
  const pty = `node-pty/prebuilds/darwin-${cpu}`;
  const unpublished = cpu === 'x64';
  return [
    { name: "the app's program", at: /^Contents\/MacOS\/Cubo$/, runs: true },
    ...HELPERS,
    {
      name: 'the Electron framework',
      at: /^Contents\/Frameworks\/Electron Framework\.framework\/Versions\/A\/Electron Framework$/,
    },
    {
      name: 'the bundled Claude program',
      at: inModules(`@anthropic-ai/claude-agent-sdk-darwin-${cpu}/claude`),
      runs: true,
    },
    { name: "sharp's binding", at: inModules(`@img/sharp-darwin-${cpu}/lib/[^/]+\\.node`) },
    {
      name: "sharp's libvips",
      at: inModules(`@img/sharp-libvips-darwin-${cpu}/lib/libvips[^/]*\\.dylib`),
    },
    { name: "node-pty's binding", at: inModules(`${pty}/pty\\.node`) },
    { name: "node-pty's spawn-helper", at: inModules(`${pty}/spawn-helper`), runs: true },
    {
      name: "onnxruntime-node's binding",
      at: inModules(`${onnx}/onnxruntime_binding\\.node`),
      unpublished,
    },
    {
      name: "onnxruntime-node's library",
      at: inModules(`${onnx}/libonnxruntime[^/]*\\.dylib`),
      unpublished,
    },
  ];
}

const runCodesign = (args) => spawnSync('codesign', args, { encoding: 'utf8' });

/** The problems that stop a release, and the warnings that do not. */
export function problemsOf({ app, cpu, codesign = runCodesign }) {
  const files = appFiles(app);
  const native = files.filter((file) => file.archs);
  // node-pty publishes the prebuilds of both Mac CPUs, and loads the one of the machine it is on.
  const otherPrebuild = `/node-pty/prebuilds/darwin-${CPUS.find((each) => each !== cpu)}/`;
  const foreign = native.filter(
    (file) => !file.archs.includes(cpu) && !file.path.includes(otherPrebuild),
  );
  const expected = (file) =>
    cpu === 'x64' && file.path.includes(ARM64_ONNX) && file.archs.includes('arm64');
  const problems = foreign
    .filter((file) => !expected(file))
    .map((file) => `${file.path} is built for ${file.archs.join(' and ')}, not ${cpu}.`);
  const noIntel = [];
  for (const part of requiredParts(cpu)) {
    const found = native.filter((file) => part.at.test(file.path) && file.archs.includes(cpu));
    if (found.length === 0) {
      if (part.unpublished) noIntel.push(part.name);
      else problems.push(`Missing: ${part.name} (no ${cpu} program at its place).`);
    }
    if (part.runs)
      for (const file of found.filter((each) => !each.executable))
        problems.push(`${file.path} is not executable.`);
  }
  for (const { name, path } of REQUIRED_FILES)
    if (!files.some((file) => file.path === path && !file.empty))
      problems.push(`Missing: ${name} (${path} is not there, or is empty).`);
  const verified = codesign(['--verify', '--deep', '--strict', app]);
  if (verified.status !== 0) {
    const reason = verified.error?.message ?? verified.stderr.trim();
    problems.push(`The signature does not verify: ${reason}`);
  }
  return { problems, warnings: noIntel.length > 0 ? [noIntelOnnx(noIntel)] : [] };
}

/** An error or a warning on the run's summary. A new line would end it, so GitHub takes them encoded. */
const annotation = (level, text) =>
  `::${level}::${text.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')}`;

/** Exit code: 0 the app can be released, 1 it has problems, 2 there was nothing to check. */
export function main(
  [app, cpu],
  { codesign, print = (line) => process.stdout.write(`${line}\n`) } = {},
) {
  if (!app || !CPUS.includes(cpu)) {
    print(USAGE);
    return 2;
  }
  if (!existsSync(app)) {
    print(annotation('error', `No app at ${app}.`));
    return 2;
  }
  const { problems, warnings } = problemsOf({ app, cpu, codesign });
  for (const each of warnings) print(annotation('warning', each));
  for (const each of problems) print(annotation('error', each));
  if (problems.length > 0) return 1;
  print(`${app} is a whole ${cpu} app.`);
  return 0;
}

// Node gives this module's real path but the path as typed in argv, which may go through a link.
if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1]))
  process.exitCode = main(process.argv.slice(2));
