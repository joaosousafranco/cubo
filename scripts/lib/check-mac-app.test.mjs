import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, rm, symlink, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { archsOf, main, problemsOf } from './check-mac-app.mjs';

const CPU_TYPES = { x64: 0x01000007, arm64: 0x0100000c };

/** The first bytes of a thin 64-bit Mach-O file for this CPU. */
const thin = (cpu) => {
  const bytes = Buffer.alloc(32);
  bytes.writeUInt32LE(0xfeedfacf, 0);
  bytes.writeUInt32LE(CPU_TYPES[cpu], 4);
  return bytes;
};

/** The header of a universal file, with 32-bit or 64-bit entries. */
const universal = (cpus, magic = 0xcafebabe) => {
  const entry = magic === 0xcafebabf ? 32 : 20;
  const bytes = Buffer.alloc(8 + entry * cpus.length);
  bytes.writeUInt32BE(magic, 0);
  bytes.writeUInt32BE(cpus.length, 4);
  cpus.forEach((cpu, index) => {
    bytes.writeUInt32BE(CPU_TYPES[cpu], 8 + entry * index);
  });
  return bytes;
};

const MODULES = 'Contents/Resources/app/node_modules';

const filesOf = (cpu) => ({
  program: 'Contents/MacOS/Cubo',
  framework: 'Contents/Frameworks/Electron Framework.framework/Versions/A/Electron Framework',
  claude: `${MODULES}/@anthropic-ai/claude-agent-sdk-darwin-${cpu}/claude`,
  sharp: `${MODULES}/@img/sharp-darwin-${cpu}/lib/sharp-darwin-${cpu}-0.35.6.node`,
  libvips: `${MODULES}/@img/sharp-libvips-darwin-${cpu}/lib/libvips-cpp.8.18.8.dylib`,
  pty: `${MODULES}/node-pty/prebuilds/darwin-${cpu}/pty.node`,
  spawnHelper: `${MODULES}/node-pty/prebuilds/darwin-${cpu}/spawn-helper`,
  onnxBinding: `${MODULES}/onnxruntime-node/bin/napi-v6/darwin/${cpu}/onnxruntime_binding.node`,
  onnxLibrary: `${MODULES}/onnxruntime-node/bin/napi-v6/darwin/${cpu}/libonnxruntime.1.30.0.dylib`,
});

const signed = () => ({ status: 0, stderr: '' });

describe('check-mac-app', () => {
  let app;

  const put = async (path, bytes, mode = 0o755) => {
    const file = join(app, path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, bytes);
    await chmod(file, mode);
  };

  const build = async (cpu) => {
    for (const path of Object.values(filesOf(cpu))) await put(path, thin(cpu));
  };

  beforeEach(async () => {
    app = join(await mkdtemp(join(tmpdir(), 'cubo-mac-app-')), 'Cubo.app');
    await mkdir(app);
  });

  afterEach(async () => {
    await rm(dirname(app), { recursive: true, force: true });
  });

  describe('archsOf', () => {
    it('reads the CPUs of thin and universal programs', () => {
      // Arrange
      const headers = [
        thin('arm64'),
        thin('x64'),
        universal(['x64', 'arm64']),
        universal(['arm64'], 0xcafebabf),
      ];

      // Act
      const archs = headers.map(archsOf);

      // Assert
      assert.deepEqual(archs, [['arm64'], ['x64'], ['x64', 'arm64'], ['arm64']]);
    });

    it('takes a script, a short file, a Windows program and a Java class for no Mac program', () => {
      // Arrange
      const javaClass = Buffer.from([0xca, 0xfe, 0xba, 0xbe, 0, 0, 0, 0x41]);
      const others = [
        Buffer.from('#!/bin/sh\n'),
        Buffer.from('MZ'),
        Buffer.from('MZ\x90\0\x03\0\0\0'),
        javaClass,
      ];

      // Act
      const archs = others.map(archsOf);

      // Assert
      assert.deepEqual(archs, [undefined, undefined, undefined, undefined]);
    });

    it('names a CPU it does not know by its number', () => {
      // Arrange
      const header = thin('arm64');
      header.writeUInt32LE(7, 4);

      // Act
      const archs = archsOf(header);

      // Assert
      assert.deepEqual(archs, ['cpu 7']);
    });
  });

  describe('problemsOf', () => {
    for (const [cpu, other] of [
      ['arm64', 'x64'],
      ['x64', 'arm64'],
    ]) {
      it(`finds none in a whole ${cpu} app, with node-pty's ${other} prebuild and other files`, async () => {
        // Arrange
        await build(cpu);
        await put(filesOf(other).pty, thin(other));
        await put(filesOf(other).spawnHelper, thin(other));
        await put(`${MODULES}/fsevents/fsevents.node`, universal(['x64', 'arm64']));
        await put(
          `${MODULES}/node-pty/prebuilds/win32-x64/pty.node`,
          Buffer.from('MZ\x90\0\x03\0\0\0'),
        );
        await symlink('nowhere', join(app, 'Contents/link'));

        // Act
        const problems = problemsOf({ app, cpu, codesign: signed });

        // Assert
        assert.deepEqual(problems, []);
      });
    }

    it('names every native file built for another CPU, wherever it is', async () => {
      // Arrange
      await build('arm64');
      await put(`${MODULES}/a/node_modules/b/b.node`, thin('x64'));
      await put(filesOf('arm64').claude, thin('x64'));

      // Act
      const problems = problemsOf({ app, cpu: 'arm64', codesign: signed });

      // Assert
      assert.deepEqual(problems.sort(), [
        `${MODULES}/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude is built for x64, not arm64.`,
        `${MODULES}/a/node_modules/b/b.node is built for x64, not arm64.`,
        'Missing: the bundled Claude program (no arm64 program at its place).',
      ]);
    });

    it('names each part that is missing', async () => {
      // Arrange
      await put('Contents/Info.plist', Buffer.from('<plist/>'));

      // Act
      const problems = problemsOf({ app, cpu: 'arm64', codesign: signed });

      // Assert
      assert.deepEqual(
        problems,
        [
          "the app's program",
          'the Electron framework',
          'the bundled Claude program',
          "sharp's binding",
          "sharp's libvips",
          "node-pty's binding",
          "node-pty's spawn-helper",
          "onnxruntime-node's binding",
          "onnxruntime-node's library",
        ].map((part) => `Missing: ${part} (no arm64 program at its place).`),
      );
    });

    it('does not take a text file for the program it stands in for', async () => {
      // Arrange
      await build('arm64');
      await put(filesOf('arm64').claude, Buffer.from('#!/bin/sh\necho no\n'));

      // Act
      const problems = problemsOf({ app, cpu: 'arm64', codesign: signed });

      // Assert
      assert.deepEqual(problems, [
        'Missing: the bundled Claude program (no arm64 program at its place).',
      ]);
    });

    it('wants the programs it starts to be executable', {
      skip: process.platform === 'win32',
    }, async () => {
      // Arrange
      await build('arm64');
      const { program, claude, spawnHelper } = filesOf('arm64');
      for (const path of [program, claude, spawnHelper]) await chmod(join(app, path), 0o644);

      // Act
      const problems = problemsOf({ app, cpu: 'arm64', codesign: signed });

      // Assert
      assert.deepEqual(
        problems.sort(),
        [claude, program, spawnHelper].sort().map((path) => `${path} is not executable.`),
      );
    });

    it('verifies the signature deeply and strictly, and says why it fails', async () => {
      // Arrange
      await build('arm64');
      const calls = [];
      const codesign = (args) => {
        calls.push(args);
        return { status: 1, stderr: 'a sealed resource is missing or invalid\n' };
      };

      // Act
      const problems = problemsOf({ app, cpu: 'arm64', codesign });

      // Assert
      assert.deepEqual(
        { calls, problems },
        {
          calls: [['--verify', '--deep', '--strict', app]],
          problems: ['The signature does not verify: a sealed resource is missing or invalid'],
        },
      );
    });

    it('says why codesign could not run', async () => {
      // Arrange
      await build('arm64');
      const codesign = () => ({ status: null, error: new Error('spawn codesign ENOENT') });

      // Act
      const problems = problemsOf({ app, cpu: 'arm64', codesign });

      // Assert
      assert.deepEqual(problems, ['The signature does not verify: spawn codesign ENOENT']);
    });
  });

  describe('main', () => {
    const run = (args, codesign = signed) => {
      const lines = [];
      const code = main(args, { codesign, print: (line) => lines.push(line) });
      return { code, lines };
    };

    it('passes a whole app', async () => {
      // Arrange
      await build('arm64');

      // Act
      const result = run([app, 'arm64']);

      // Assert
      assert.deepEqual(result, { code: 0, lines: [`${app} is a whole arm64 app.`] });
    });

    it('fails with a warning for each problem', async () => {
      // Arrange
      await build('arm64');
      await unlink(join(app, filesOf('arm64').libvips));

      // Act
      const result = run([app, 'arm64']);

      // Assert
      assert.deepEqual(result, {
        code: 1,
        lines: ["::warning::Missing: sharp's libvips (no arm64 program at its place)."],
      });
    });

    it('fails when there is no app, or no such CPU', () => {
      // Arrange
      const missing = join(app, 'nothing.app');

      // Act
      const results = [run([missing, 'arm64']), run([app, 'ia32']), run([])];

      // Assert
      const usage = 'Usage: node scripts/lib/check-mac-app.mjs <Cubo.app> <arm64|x64>';
      assert.deepEqual(results, [
        { code: 2, lines: [`::warning::No app at ${missing}.`] },
        { code: 2, lines: [usage] },
        { code: 2, lines: [usage] },
      ]);
    });
  });
});
