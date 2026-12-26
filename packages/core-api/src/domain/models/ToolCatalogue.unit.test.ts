import { ToolCatalogue } from './ToolCatalogue';

describe('ToolCatalogue', () => {
  const catalogue = new ToolCatalogue();

  describe('all', () => {
    it('holds the starting list, each tool once, by name', () => {
      // Act
      const names = catalogue.all().map((tool) => tool.name);

      // Assert
      expect(names).toEqual([
        'node',
        'npm',
        'python',
        'git',
        'gh',
        'jq',
        'yq',
        'sqlite3',
        'pandoc',
        'ffmpeg',
        'magick',
        'rg',
        'curl',
        'pwsh',
        'awk',
        'sed',
        'csvkit',
        'duckdb',
      ]);
      expect(new Set(names).size).toBe(names.length);
    });

    it.each(['darwin', 'linux', 'win32'] as const)(
      'gives every tool at least one command to look for on %s, without a path or an extension in it',
      (platform) => {
        // Act
        const commands = catalogue.all().flatMap((tool) => catalogue.commandsOf(tool, platform));

        // Assert
        expect(commands.length).toBeGreaterThanOrEqual(catalogue.all().length);
        expect(commands.every((command) => /^[A-Za-z0-9][A-Za-z0-9._+-]*$/.test(command))).toBe(
          true,
        );
      },
    );

    it('gives every package id the shape its manager uses', () => {
      // Act
      const bad = catalogue
        .all()
        .flatMap((tool) =>
          (['brew', 'apt', 'winget'] as const)
            .map((manager) => [tool.name, manager, tool.packages[manager]] as const)
            .filter(([, manager, id]) => id !== undefined && !catalogue.idFits(manager, id)),
        );

      // Assert
      expect(bad).toEqual([]);
    });

    it('pins a publisher for every tool that has a winget id, and for no other', () => {
      // Act
      const wrong = catalogue
        .all()
        .filter((tool) => (tool.packages.winget !== undefined) !== Boolean(tool.wingetPublisher))
        .map((tool) => tool.name);

      // Assert
      expect(wrong).toEqual([]);
    });

    it('gives every version probe a flag and a pattern that reads a version out of what the tool prints', () => {
      // Arrange
      const printed: Record<string, string> = {
        node: 'v22.1.0',
        npm: '10.9.2',
        python: 'Python 3.13.5',
        git: 'git version 2.47.3',
        gh: 'gh version 2.46.0 (2024-02-01)\nhttps://github.com/cli/cli/releases/tag/v2.46.0',
        jq: 'jq-1.7.1',
        yq: 'yq (https://github.com/mikefarah/yq/) version v4.44.3',
        sqlite3: '3.46.1 2024-08-13 09:16:08 (64-bit)',
        pandoc: 'pandoc 3.1.11.1\nFeatures: +server',
        ffmpeg: 'ffmpeg version 7.1.6 Copyright (c) 2000-2025',
        magick: 'Version: ImageMagick 7.1.1-43 Q16-HDRI x86_64',
        rg: 'ripgrep 14.1.1',
        curl: 'curl 8.14.1 (x86_64-pc-linux-gnu)',
        pwsh: 'PowerShell 7.5.1',
        csvkit: 'csvlook 2.0.1',
        duckdb: 'v1.2.0 5f5512b827',
      };

      // Act
      const read = catalogue
        .all()
        .filter((tool) => tool.versionArgs)
        .map((tool) => [tool.name, printed[tool.name]?.match(tool.versionPattern)?.[1]]);

      // Assert
      expect(read).toEqual([
        ['node', '22.1.0'],
        ['npm', '10.9.2'],
        ['python', '3.13.5'],
        ['git', '2.47.3'],
        ['gh', '2.46.0'],
        ['jq', '1.7.1'],
        ['yq', '4.44.3'],
        ['sqlite3', '3.46.1'],
        ['pandoc', '3.1.11.1'],
        ['ffmpeg', '7.1.6'],
        ['magick', '7.1.1-43'],
        ['rg', '14.1.1'],
        ['curl', '8.14.1'],
        ['pwsh', '7.5.1'],
        ['csvkit', '2.0.1'],
        ['duckdb', '1.2.0'],
      ]);
    });

    it('does not run awk or sed to ask their version: they say it in different ways, or not at all', () => {
      // Act
      const silent = catalogue
        .all()
        .filter((tool) => !tool.versionArgs)
        .map((tool) => tool.name);

      // Assert
      expect(silent).toEqual(['awk', 'sed']);
    });

    it('keeps apt’s yq off the list, because it is a different program from the one Homebrew and winget have', () => {
      // Act
      const yq = catalogue.find('yq');

      // Assert
      expect(yq?.packages).toEqual({ brew: 'yq', winget: 'MikeFarah.yq' });
    });
  });

  describe('find', () => {
    it('gives a tool by its name, and nothing for a name that is not on the list', () => {
      // Act
      const jq = catalogue.find('jq');
      const unknown = catalogue.find('jqq');

      // Assert
      expect(jq?.packages).toEqual({ brew: 'jq', apt: 'jq', winget: 'jqlang.jq' });
      expect(unknown).toBeUndefined();
    });
  });

  describe('commandsOf', () => {
    it('gives each system its own commands for a tool', () => {
      // Arrange
      const python = catalogue.find('python');
      const pwsh = catalogue.find('pwsh');

      // Act
      const commands = [
        catalogue.commandsOf(python!, 'darwin'),
        catalogue.commandsOf(python!, 'linux'),
        catalogue.commandsOf(python!, 'win32'),
        catalogue.commandsOf(pwsh!, 'win32'),
      ];

      // Assert
      expect(commands).toEqual([
        ['python3', 'python'],
        ['python3', 'python'],
        ['py', 'python', 'python3'],
        ['pwsh', 'powershell'],
      ]);
    });

    it('gives a system that is none of the three the commands of Linux', () => {
      // Act
      const commands = catalogue.commandsOf(catalogue.find('jq')!, 'freebsd');

      // Assert
      expect(commands).toEqual(['jq']);
    });
  });

  describe('idFits', () => {
    it.each([
      ['brew', 'python@3.13', true],
      ['brew', 'gnu-sed', true],
      ['brew', 'jq; reboot', false],
      ['brew', '-jq', false],
      ['apt', 'nodejs', true],
      ['apt', 'libstdc++6', true],
      ['apt', 'Jq', false],
      ['apt', 'a', false],
      ['apt', 'jq --purge', false],
      ['winget', 'BurntSushi.ripgrep.MSVC', true],
      ['winget', 'Python.Python.3.13', true],
      ['winget', 'jq', false],
      ['winget', 'jqlang.jq && calc', false],
    ] as const)('says the %s id %s fits: %s', (manager, id, fits) => {
      // Act
      const result = catalogue.idFits(manager, id);

      // Assert
      expect(result).toBe(fits);
    });
  });
});
