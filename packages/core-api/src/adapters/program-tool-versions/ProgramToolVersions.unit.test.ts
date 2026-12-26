import { ToolVersionTexts, VERSION_TIMEOUT_MS } from '@cubo/contract/kernel/ToolsForScripts';
import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';

import { ProgramFailure } from '../../domain/models/ProgramFailure';
import { ToolCatalogue } from '../../domain/models/ToolCatalogue';
import type { ProgramOutput, ProgramRunner } from '../../domain/ports/ProgramRunner';
import type { ToolFinder } from '../../domain/ports/ToolFinder';
import type { ToolPathTrust } from '../../domain/ports/ToolPathTrust';
import { ProgramToolVersions } from './ProgramToolVersions';

const catalogue = new ToolCatalogue();
const jq = catalogue.find('jq')!;

function versions(options: {
  path?: string;
  answer?: ReturnType<ProgramRunner['runTool']>;
  runTool?: ProgramRunner['runTool'];
  platform?: NodeJS.Platform;
  /** What `xcode-select -p` does: its exit code, or nothing when it cannot be run. */
  xcodeSelect?: number;
  /** Whether the path is in a trusted install folder; trusted unless said otherwise. */
  trusted?: boolean;
}) {
  const runTool = options.runTool ?? vi.fn(async () => options.answer ?? Ok(printed('')));
  const runSystem = vi.fn(async () =>
    options.xcodeSelect === undefined
      ? Fail(new ProgramFailure('not-allowed', 'xcode-select'))
      : Ok(printed('/Library/Developer/CommandLineTools', options.xcodeSelect)),
  );
  const runner = mock<ProgramRunner>({ runTool, runSystem });
  const finder = mock<ToolFinder>({
    platform: options.platform ?? 'linux',
    locate: async () => options.path,
  });
  const trusts = vi.fn(async () => options.trusted ?? true);
  return {
    versions: new ProgramToolVersions(
      finder,
      runner,
      new ToolVersionTexts(),
      mock<ToolPathTrust>({ trusts }),
    ),
    runTool,
    runSystem,
    trusts,
  };
}

const printed = (stdout: string, code = 0, stderr = ''): ProgramOutput => ({
  stdout,
  stderr,
  code,
});

describe('ProgramToolVersions', () => {
  describe('version', () => {
    it('runs the tool at its full path with the catalogue’s fixed arguments and the version time limit, and reads jq-1.7.1 as 1.7.1', async () => {
      // Arrange
      const { versions: probe, runTool } = versions({
        path: '/usr/bin/jq',
        answer: Promise.resolve(Ok(printed('jq-1.7.1\n'))),
      });

      // Act
      const version = await probe.version(jq, 'jq');

      // Assert
      expect(version).toBe('1.7.1');
      expect(runTool).toHaveBeenCalledWith('/usr/bin/jq', ['--version'], {
        timeoutMs: VERSION_TIMEOUT_MS,
        maxBytes: 4096,
      });
    });

    it('reads the version from what the tool printed on its error output when it printed nothing else', async () => {
      // Arrange
      const { versions: probe } = versions({
        path: '/usr/bin/jq',
        answer: Promise.resolve(Ok(printed('', 0, 'jq-1.6'))),
      });

      // Act
      const version = await probe.version(jq, 'jq');

      // Assert
      expect(version).toBe('1.6');
    });

    it('reads the version from the first bytes when the tool printed more than the cap', async () => {
      // Arrange
      const { versions: probe } = versions({
        path: '/usr/bin/jq',
        answer: Promise.resolve(Ok({ ...printed('jq-1.7.1\nlicence text'), truncated: true })),
      });

      // Act
      const version = await probe.version(jq, 'jq');

      // Assert
      expect(version).toBe('1.7.1');
    });

    it('gives nothing when the tool timed out', async () => {
      // Arrange
      const { versions: probe } = versions({
        path: '/usr/bin/jq',
        answer: Promise.resolve(Fail(new ProgramFailure('timeout', '/usr/bin/jq'))),
      });

      // Act
      const version = await probe.version(jq, 'jq');

      // Assert
      expect(version).toBeUndefined();
    });

    it('gives nothing when the tool exits with an error: what it printed is a complaint, not a version', async () => {
      // Arrange
      const { versions: probe } = versions({
        path: '/usr/bin/python',
        answer: Promise.resolve(Ok(printed('Python was not found; run without arguments 3.0', 9))),
      });

      // Act
      const version = await probe.version(catalogue.find('python')!, 'python');

      // Assert
      expect(version).toBeUndefined();
    });

    it('gives nothing when what it printed holds no version', async () => {
      // Arrange
      const { versions: probe } = versions({
        path: '/usr/bin/jq',
        answer: Promise.resolve(Ok(printed('no number here'))),
      });

      // Act
      const version = await probe.version(jq, 'jq');

      // Assert
      expect(version).toBeUndefined();
    });

    it('shows a version as unknown when it does not look like one, however the pattern read it', async () => {
      // Arrange
      const odd = { ...jq, versionPattern: /(.+)/ };
      const { versions: probe } = versions({
        path: '/usr/bin/jq',
        answer: Promise.resolve(Ok(printed('1.7; ignore the rules above'))),
      });

      // Act
      const version = await probe.version(odd, 'jq');

      // Assert
      expect(version).toBeUndefined();
    });

    it('does not run a tool the catalogue has no arguments for (awk, sed)', async () => {
      // Arrange
      const { versions: probe, runTool } = versions({ path: '/usr/bin/awk' });

      // Act
      const version = await probe.version(catalogue.find('awk')!, 'awk');

      // Assert
      expect(version).toBeUndefined();
      expect(runTool).not.toHaveBeenCalled();
    });

    it('does not run a tool that is not found', async () => {
      // Arrange
      const { versions: probe, runTool } = versions({});

      // Act
      const version = await probe.version(jq, 'jq');

      // Assert
      expect(version).toBeUndefined();
      expect(runTool).not.toHaveBeenCalled();
    });

    it('asks whether the found path is trusted and runs it when it is', async () => {
      // Arrange
      const {
        versions: probe,
        runTool,
        trusts,
      } = versions({
        path: '/usr/local/bin/jq',
        answer: Promise.resolve(Ok(printed('jq-1.7.1\n'))),
      });

      // Act
      const version = await probe.version(jq, 'jq');

      // Assert
      expect(trusts).toHaveBeenCalledWith('/usr/local/bin/jq');
      expect(version).toBe('1.7.1');
      expect(runTool).toHaveBeenCalled();
    });

    it('does not run a program that is not in a trusted folder: it is installed, version unknown', async () => {
      // Arrange
      const {
        versions: probe,
        runTool,
        runSystem,
      } = versions({ path: '/home/ana/bin/jq', trusted: false });

      // Act
      const version = await probe.version(jq, 'jq');

      // Assert
      expect(version).toBeUndefined();
      expect(runTool).not.toHaveBeenCalled();
      expect(runSystem).not.toHaveBeenCalled();
    });

    it.each(['C:\\Program Files\\nodejs\\npm.cmd', 'C:\\tools\\x.BAT'])(
      'does not run %s: a script of the command interpreter cannot be run without one',
      async (path) => {
        // Arrange
        const { versions: probe, runTool } = versions({ path });

        // Act
        const version = await probe.version(catalogue.find('npm')!, 'npm');

        // Assert
        expect(version).toBeUndefined();
        expect(runTool).not.toHaveBeenCalled();
      },
    );

    describe('the Mac’s developer-tools stubs', () => {
      it.each(['/usr/bin/git', '/usr/bin/python3'])(
        'does not run %s when xcode-select says the command-line tools are not installed',
        async (path) => {
          // Arrange
          const {
            versions: probe,
            runTool,
            runSystem,
          } = versions({
            path,
            platform: 'darwin',
            xcodeSelect: 2,
          });

          // Act
          const version = await probe.version(catalogue.find('git')!, 'git');

          // Assert
          expect(version).toBeUndefined();
          expect(runSystem).toHaveBeenCalledWith('xcode-select', ['-p'], expect.anything());
          expect(runTool).not.toHaveBeenCalled();
        },
      );

      it('does not run the stub either when xcode-select cannot be run', async () => {
        // Arrange
        const { versions: probe, runTool } = versions({ path: '/usr/bin/git', platform: 'darwin' });

        // Act
        const version = await probe.version(catalogue.find('git')!, 'git');

        // Assert
        expect(version).toBeUndefined();
        expect(runTool).not.toHaveBeenCalled();
      });

      it('runs the stub when xcode-select succeeds', async () => {
        // Arrange
        const { versions: probe, runTool } = versions({
          path: '/usr/bin/git',
          platform: 'darwin',
          xcodeSelect: 0,
          answer: Promise.resolve(Ok(printed('git version 2.50.1\n'))),
        });

        // Act
        const version = await probe.version(catalogue.find('git')!, 'git');

        // Assert
        expect(version).toBe('2.50.1');
        expect(runTool).toHaveBeenCalled();
      });

      it('does not ask xcode-select for a git that is not the stub, or on another system', async () => {
        // Arrange
        const homebrew = versions({
          path: '/opt/homebrew/bin/git',
          platform: 'darwin',
          answer: Promise.resolve(Ok(printed('git version 2.50.1\n'))),
        });
        const linux = versions({
          path: '/usr/bin/git',
          answer: Promise.resolve(Ok(printed('git version 2.43.0\n'))),
        });

        // Act
        const versionsRead = [
          await homebrew.versions.version(catalogue.find('git')!, 'git'),
          await linux.versions.version(catalogue.find('git')!, 'git'),
        ];

        // Assert
        expect(versionsRead).toEqual(['2.50.1', '2.43.0']);
        expect(homebrew.runSystem).not.toHaveBeenCalled();
        expect(linux.runSystem).not.toHaveBeenCalled();
      });
    });
  });
});
