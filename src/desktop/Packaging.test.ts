import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The download links in the README point at fixed file names in the latest release, so they keep working across
 * releases. These tests hold the packaging config, the README and the release workflow to the same six names.
 */

const ROOT = join(import.meta.dirname, '../..');
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');

const PACKAGES = [
  'Cubo-mac-arm64.dmg',
  'Cubo-mac-x64.dmg',
  'Cubo-windows-x64-setup.exe',
  'Cubo-linux-x86_64.AppImage',
  'Cubo-linux-amd64.deb',
  'Cubo-linux-x86_64.rpm',
];

const LATEST_DOWNLOAD = 'https://github.com/joaosousafranco/cubo/releases/latest/download/';

/** The file names electron-builder gives each target, from its `artifactName` templates and the listed architectures. */
function packagedNames(config: string): string[] {
  const names: string[] = [];
  for (const [, target, template] of config.matchAll(/^(\w+):\n(?:\s+.*\n)*?\s+artifactName: (\S+)$/gm)) {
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
    expect({ names, macArches: /target: dmg\n\s+arch: \[arm64, x64\]/.test(config) }).toEqual({
      names: [...PACKAGES].sort(),
      macArches: true,
    });
  });

  it('are linked from the README at their latest-release download address', () => {
    // Arrange
    const readme = read('README.md');

    // Act
    const links = [...readme.matchAll(/\((https:\/\/github\.com\/[^)]+\/releases\/latest\/download\/[^)]+)\)/g)].map(
      ([, link]) => link,
    );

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
      uploads: ['dmg', 'exe', 'AppImage', 'deb', 'rpm'].map((ext) => workflow.includes(`release/*.${ext}`)),
      latest: /gh release create[\s\S]*--latest/.test(workflow),
      actionsPinned: [...workflow.matchAll(/uses: \S+@(\S+)/g)].every(([, ref]) => /^[0-9a-f]{40}$/.test(String(ref))),
    };

    // Assert
    expect(facts).toEqual({
      onPushToMain: true,
      runsTests: false,
      uploads: [true, true, true, true, true],
      latest: true,
      actionsPinned: true,
    });
  });
});
