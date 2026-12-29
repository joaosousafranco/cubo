import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The download links in the README point at fixed file names in the latest release, so they keep working across
 * releases. These tests hold the packaging config, the README, the release workflow and the Homebrew cask to the same
 * six names, and the workflow to publishing from main only.
 */

const REPOSITORY = join(import.meta.dirname, '../../..');
const PACKAGE = join(import.meta.dirname, '..');
const read = (path: string) =>
  readFileSync(
    join(/^(electron-builder\.yml|packaging\/)/.test(path) ? PACKAGE : REPOSITORY, path),
    'utf8',
  );

const PACKAGES = [
  'Cubo-mac-arm64.dmg',
  'Cubo-mac-x64.dmg',
  'Cubo-windows-x64-setup.exe',
  'Cubo-linux-x86_64.AppImage',
  'Cubo-linux-amd64.deb',
  'Cubo-linux-x86_64.rpm',
];

const LATEST_DOWNLOAD = 'https://github.com/joaosousafranco/cubo/releases/latest/download/';
const VERSIONED_DOWNLOAD = 'https://github.com/joaosousafranco/cubo/releases/download/v#{version}/';
const MAIN_ONLY = "if: github.ref == 'refs/heads/main'";

/** Each job of the workflow by its id, with the lines that describe it. */
function jobs(workflow: string): Record<string, string> {
  const [, body = ''] = workflow.split(/^jobs:\n/m);
  const found: Record<string, string> = {};
  for (const [, id, lines] of body.matchAll(/^ {2}([\w-]+):\n((?: {4}.*\n|\n)*)/gm))
    found[String(id)] = String(lines);
  return found;
}

/** The `package` job's matrix rows: each row's keys and values. */
function matrixRows(workflow: string): Record<string, string>[] {
  const [, include = ''] = /include:\n([\s\S]*?)\n {4}runs-on:/.exec(workflow) ?? [];
  return include
    .replace(/^\s*#.*\n/gm, '')
    .split(/^ +- /m)
    .slice(1)
    .map((row) =>
      Object.fromEntries(
        [...row.matchAll(/^\s*(\w+): (.+)$/gm)].map(([, key, value]) => [key, value]),
      ),
    );
}

/** The `package` job's steps in order, each with the lines that describe it, comments left out. */
function packagingSteps(workflow: string): string[] {
  const { package: packaging = '' } = jobs(workflow);
  const [, steps = ''] = packaging.split(/^ {4}steps:\n/m);
  return steps
    .replace(/^\s*#.*\n/gm, '')
    .split(/^ {6}- /m)
    .slice(1);
}

/** The file names electron-builder gives each target, from its `artifactName` templates and the listed architectures. */
function packagedNames(config: string): string[] {
  const names: string[] = [];
  for (const [, target, template] of config.matchAll(
    /^(\w+):\n(?:[ \t][^\n]*\n)*?[ \t]+artifactName: (\S+)$/gm,
  )) {
    const ext = target === 'nsis' ? 'exe' : target === 'appImage' ? 'AppImage' : String(target);
    const arches = target === 'dmg' ? ['arm64', 'x64'] : ['x64'];
    for (const arch of arches)
      names.push(
        String(template)
          .replace(/\$\{arch\}/, arch)
          .replace(/\$\{ext\}/, ext),
      );
  }
  return names.sort();
}

describe('Desktop packages', () => {
  it('are named the six fixed names by the packaging config', () => {
    // Arrange
    const config = read('electron-builder.yml');

    // Act
    const names = packagedNames(config);

    // Assert
    expect(names).toEqual([...PACKAGES].sort());
  });

  it('are built for both Mac architectures on the Intel machine, and signed ad hoc', () => {
    // Arrange
    const config = read('electron-builder.yml');
    const workflow = read('.github/workflows/release.yml');

    // Act
    const facts = {
      // An architecture list in the config would win over the command line, and each job would build both.
      archesFromCommandLine: !/target: dmg\n\s+arch:/.test(config),
      macRows: matrixRows(workflow)
        .filter((row) => row.flags?.startsWith('--mac'))
        .map(({ os, flags, cpu, app }) => ({ os, flags, cpu, app })),
      adHoc: /^mac:\n(?: {2}.*\n)*? {2}identity: (['"])-\1$/m.test(config),
    };

    // Assert
    expect(facts).toEqual({
      archesFromCommandLine: true,
      macRows: [
        {
          os: 'macos-15-intel',
          flags: '--mac --arm64',
          cpu: 'arm64',
          app: 'release/mac-arm64/Cubo.app',
        },
        { os: 'macos-15-intel', flags: '--mac --x64', cpu: 'x64', app: 'release/mac/Cubo.app' },
      ],
      adHoc: true,
    });
  });

  it('are uploaded under a name of their own by each job, which the publishing jobs download', () => {
    // Arrange
    const workflow = read('.github/workflows/release.yml');

    // Act
    const facts = {
      artifacts: matrixRows(workflow).map((row) => row.artifact),
      uploadedByName: workflow.includes(`name: packages-\${{ matrix.artifact }}\n`),
      downloaded: [...workflow.matchAll(/pattern: (\S+)/g)].map(([, pattern]) => pattern),
    };

    // Assert
    expect(facts).toEqual({
      artifacts: ['macos-arm64', 'macos-x64', 'windows-x64', 'linux-x64'],
      uploadedByName: true,
      downloaded: ['packages-*', 'packages-macos-*'],
    });
  });

  it('get the arm64 dependencies after the build and before the arm64 packaging, running no install script', () => {
    // Arrange
    const workflow = read('.github/workflows/release.yml');

    // Act
    const steps = packagingSteps(workflow);
    const at = (name: string) => steps.findIndex((step) => step.startsWith(`name: ${name}\n`));
    const crossInstall = steps[at('Install the arm64 dependencies')] ?? '';
    const facts = {
      order: [
        at('Install'),
        at('Set the version'),
        at('Build'),
        at('Install the arm64 dependencies'),
        at('Package'),
      ],
      condition: /^ {8}if: (.+)$/m.exec(crossInstall)?.[1],
      commands: crossInstall
        .split('\n')
        .filter((line) => line.startsWith(' '.repeat(10)))
        .map((line) => line.trim()),
    };

    // Assert
    expect(facts.order).toEqual([...facts.order].sort((a, b) => a - b));
    expect(facts.order).not.toContain(-1);
    expect(facts.condition).toBe("matrix.name == 'macOS arm64'");
    expect(facts.commands).toEqual([
      'npm ci --legacy-peer-deps --os=darwin --cpu=arm64 --ignore-scripts',
      'node packages/core-api/scripts/postinstall.mjs',
    ]);
  });

  it('have the packaged Mac app checked, which stops an arm64 release and only warns on x64', () => {
    // Arrange
    const workflow = read('.github/workflows/release.yml');

    // Act
    const steps = packagingSteps(workflow);
    const at = (name: string) => steps.findIndex((step) => step.startsWith(`name: ${name}\n`));
    const check = steps[at('Check the Mac app')] ?? '';
    const facts = {
      afterPackage: at('Check the Mac app') === at('Package') + 1,
      condition: /^ {8}if: (.+)$/m.exec(check)?.[1],
      continueOnError: /^ {8}continue-on-error: (.+)$/m.exec(check)?.[1],
      command: /^ {8}run: (.+)$/m.exec(check)?.[1],
    };

    // Assert
    expect(facts).toEqual({
      afterPackage: true,
      condition: "runner.os == 'macOS'",
      continueOnError: `\${{ matrix.cpu == 'x64' }}`,
      command: `node scripts/lib/check-mac-app.mjs "packages/desktop/\${{ matrix.app }}" \${{ matrix.cpu }}`,
    });
  });

  it('are linked from the README at their latest-release download address', () => {
    // Arrange
    const readme = read('README.md');

    // Act
    const links = [
      ...readme.matchAll(/\((https:\/\/github\.com\/[^)]+\/releases\/latest\/download\/[^)]+)\)/g),
    ].map(([, link]) => link);

    // Assert
    expect(links.sort()).toEqual(PACKAGES.map((name) => `${LATEST_DOWNLOAD}${name}`).sort());
  });

  it('are released as the latest on every push to main, without running the tests', () => {
    // Arrange
    const workflow = read('.github/workflows/release.yml');

    // Act
    const facts = {
      onPushToMain: /on:\n\s+push:\n\s+branches: \[main\]/.test(workflow),
      runsTests: /npm (run )?test|vitest|playwright test|--coverage/.test(workflow),
      uploads: ['dmg', 'exe', 'AppImage', 'deb', 'rpm'].map((ext) =>
        workflow.includes(`release/*.${ext}`),
      ),
      latest: /gh release create[\s\S]*--latest/.test(workflow),
      versionFromPackageJson: workflow.includes("require('./package.json').version"),
      hardCodedVersion: /RELEASE_MINOR|['"]\d+\.\d+['"]/.test(workflow),
      actionsPinned: [...workflow.matchAll(/uses: \S+@(\S+)/g)].every(([, ref]) =>
        /^[0-9a-f]{40}$/.test(String(ref)),
      ),
    };

    // Assert
    expect(facts).toEqual({
      onPushToMain: true,
      runsTests: false,
      uploads: [true, true, true, true, true],
      latest: true,
      versionFromPackageJson: true,
      hardCodedVersion: false,
      actionsPinned: true,
    });
  });

  it('are published, and the tap updated, from main only, which no run on another branch can cancel', () => {
    // Arrange
    const workflow = read('.github/workflows/release.yml');

    // Act
    const { release = '', homebrew = '', package: packaging = '' } = jobs(workflow);
    const facts = {
      releaseMainOnly: release.includes(MAIN_ONLY),
      homebrewMainOnly: homebrew.includes(MAIN_ONLY),
      homebrewAfterRelease: /needs: \[.*\brelease\b.*\]/.test(homebrew),
      packagesOnAnyBranch: packaging.length > 0 && !packaging.includes(MAIN_ONLY),
      concurrencyPerBranch:
        /concurrency:\n(?:\s+#.*\n)*\s+group: release-\$\{\{ github\.ref \}\}/.test(workflow),
    };

    // Assert
    expect(facts).toEqual({
      releaseMainOnly: true,
      homebrewMainOnly: true,
      homebrewAfterRelease: true,
      packagesOnAnyBranch: true,
      concurrencyPerBranch: true,
    });
  });
});

describe('Homebrew cask', () => {
  it("downloads this release's Mac packages by their fixed names, for each architecture", () => {
    // Arrange
    const cask = read('packaging/homebrew/cubo.rb');

    // Act
    const urls = {
      arm: /on_arm do[\s\S]*?url "([^"]+)"[\s\S]*?end/.exec(cask)?.[1],
      intel: /on_intel do[\s\S]*?url "([^"]+)"[\s\S]*?end/.exec(cask)?.[1],
    };

    // Assert
    expect(urls).toEqual({
      arm: `${VERSIONED_DOWNLOAD}Cubo-mac-arm64.dmg`,
      intel: `${VERSIONED_DOWNLOAD}Cubo-mac-x64.dmg`,
    });
  });

  it('installs the packaged app, leaves the quarantine alone and keeps the office data on a zap', () => {
    // Arrange
    const cask = read('packaging/homebrew/cubo.rb');
    const productName = /^productName: (.+)$/m.exec(read('electron-builder.yml'))?.[1];

    // Act
    const [, zap = ''] = /zap trash: \[([\s\S]*?)\]/.exec(cask) ?? [];
    const facts = {
      app: /^ {2}app "(.+)"$/m.exec(cask)?.[1],
      touchesQuarantine: /quarantine|xattr|postflight/.test(cask.replace(/^\s*#.*$/gm, '')),
      zapsOfficeData: zap.includes('~/.cubo'),
      explainsOpenAnyway: /caveats[\s\S]*Privacy & Security[\s\S]*Open Anyway/.test(cask),
    };

    // Assert
    expect(facts).toEqual({
      app: `${productName}.app`,
      touchesQuarantine: false,
      zapsOfficeData: false,
      explainsOpenAnyway: true,
    });
  });

  it('has every value it leaves open filled in by the workflow, which skips the tap without its deploy key', () => {
    // Arrange
    const cask = read('packaging/homebrew/cubo.rb');
    const { homebrew = '' } = jobs(read('.github/workflows/release.yml'));

    // Act
    const open = [...cask.matchAll(/\{\{(\w+)\}\}/g)].map(([, name]) => name);
    const filled = [...homebrew.matchAll(/s\|\{\{(\w+)\}\}\|/g)].map(([, name]) => name);
    const facts = {
      filled: filled.sort(),
      // The workflow fails a cask that still has '{{' in it, so nothing else in the cask may have one.
      strayBraces: cask.split('{{').length - 1 - open.length,
      checksums: ['Cubo-mac-arm64.dmg', 'Cubo-mac-x64.dmg'].map((name) =>
        homebrew.includes(`sha256sum packages/${name}`),
      ),
      deployKeySecret: homebrew.includes('secrets.HOMEBREW_TAP_DEPLOY_KEY'),
      noToken: !homebrew.includes('TOKEN'),
      skipsWithoutKey: /if \[ -z "\$TAP_DEPLOY_KEY" \]/.test(homebrew),
      tapOverSsh: homebrew.includes('git@github.com:joaosousafranco/homebrew-tap.git'),
    };

    // Assert
    expect(facts).toEqual({
      filled: open.sort(),
      strayBraces: 0,
      checksums: [true, true],
      deployKeySecret: true,
      noToken: true,
      skipsWithoutKey: true,
      tapOverSsh: true,
    });
  });

  it('is filled in by the workflow from where the cask is, read from the repository root', () => {
    // Arrange
    const { homebrew = '' } = jobs(read('.github/workflows/release.yml'));

    // Act
    const [, template = ''] = /^\s+(\S+\.rb) > cubo\.rb$/m.exec(homebrew) ?? [];

    // Assert
    expect(existsSync(join(REPOSITORY, template))).toBe(true);
    expect(read(template)).toBe(read('packaging/homebrew/cubo.rb'));
  });

  it('pushes to the tap with the deploy key only, against GitHub’s pinned host key, and removes the key after', () => {
    // Arrange
    const { homebrew = '' } = jobs(read('.github/workflows/release.yml'));

    // Act
    const facts = {
      keyFileIsPrivate: homebrew.includes('chmod 600 "$RUNNER_TEMP/tap_deploy_key"'),
      sshUsesOnlyTheKey:
        /GIT_SSH_COMMAND: ssh -i \$\{\{ runner\.temp \}\}\/tap_deploy_key -o IdentitiesOnly=yes -o UserKnownHostsFile=\$\{\{ runner\.temp \}\}\/tap_known_hosts -o StrictHostKeyChecking=yes\n/.test(
          homebrew,
        ),
      pinnedHostKey: homebrew.includes(
        'github.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl',
      ),
      neverAcceptsNewHosts: !homebrew.includes('accept-new'),
      removesKeyAlways:
        /if: always\(\)\n\s+shell: bash\n\s+run: rm -f "\$RUNNER_TEMP\/tap_deploy_key"/.test(
          homebrew,
        ),
      actionsPinnedToSha: [...homebrew.matchAll(/uses: \S+@(\S+)/g)].every(([, ref = '']) =>
        /^[0-9a-f]{40}$/.test(ref),
      ),
    };

    // Assert
    expect(facts).toEqual({
      keyFileIsPrivate: true,
      sshUsesOnlyTheKey: true,
      pinnedHostKey: true,
      neverAcceptsNewHosts: true,
      removesKeyAlways: true,
      actionsPinnedToSha: true,
    });
  });

  it('is how the README tells Mac users to install with Homebrew', () => {
    // Arrange
    const readme = read('README.md');

    // Act
    const install = readme.includes('brew install --cask joaosousafranco/tap/cubo');

    // Assert
    expect(install).toBe(true);
  });
});
