import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mock } from '@jsfsi-core/ts-crossplatform';
import type { Provider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { ACPAgentRuntime } from '../../adapters/acp-agent-runtime/ACPAgentRuntime';
import { AppCheckCommands } from '../../adapters/app-check-commands/AppCheckCommands';
import { DebianInstaller } from '../../adapters/debian-installer/DebianInstaller';
import { FolderCheckpoints } from '../../adapters/folder-checkpoints/FolderCheckpoints';
import { MacInstaller } from '../../adapters/mac-installer/MacInstaller';
import { NoInstaller } from '../../adapters/no-installer/NoInstaller';
import { NodeInstallHost } from '../../adapters/node-install-host/NodeInstallHost';
import { NodeProgramRunner } from '../../adapters/node-program-runner/NodeProgramRunner';
import { OsRelease } from '../../adapters/os-release/OsRelease';
import { LinuxToolFinder } from '../../adapters/path-tool-finder/LinuxToolFinder';
import { MacToolFinder } from '../../adapters/path-tool-finder/MacToolFinder';
import { WindowsToolFinder } from '../../adapters/path-tool-finder/WindowsToolFinder';
import { ProgramToolVersions } from '../../adapters/program-tool-versions/ProgramToolVersions';
import { WindowsInstaller } from '../../adapters/windows-installer/WindowsInstaller';
import { AppCommands } from '../../domain/ports/AppCommands';
import { ChatTranscriptStore } from '../../domain/ports/ChatTranscriptStore';
import { Checkpoints } from '../../domain/ports/Checkpoints';
import { FloorDataFolders } from '../../domain/ports/FloorDataFolders';
import { Installer } from '../../domain/ports/Installer';
import { InstallHost } from '../../domain/ports/InstallHost';
import { ProgramRunner } from '../../domain/ports/ProgramRunner';
import { TaskTranscriptStore } from '../../domain/ports/TaskTranscriptStore';
import { ToolFinder } from '../../domain/ports/ToolFinder';
import { ToolVersions } from '../../domain/ports/ToolVersions';
import { TranscriptStore } from '../../domain/ports/TranscriptStore';
import { WorkshopTranscriptStore } from '../../domain/ports/WorkshopTranscriptStore';
import { FloorDataFiles } from '../../repositories/floor-split-repository/FloorDataFiles';
import { InMemoryTranscripts } from '../../repositories/in-memory-transcripts/InMemoryTranscripts';
import { JsonChatTranscriptStore } from '../../repositories/json-chat-transcript-store/JsonChatTranscriptStore';
import { JsonTaskTranscriptStore } from '../../repositories/json-task-transcript-store/JsonTaskTranscriptStore';
import { JsonToolProposalsRepository } from '../../repositories/tool-proposals-repository/JsonToolProposalsRepository';
import { ToolProposalsRepository } from '../../repositories/tool-proposals-repository/ToolProposalsRepository';
import { OFFICE_CONFIG_TOKEN } from '../office-configuration.service';
import { OfficeDataFolder } from '../office-data-folder/OfficeDataFolder';
import { adaptersProviders, installerFor, toolFinderFor } from './adapters.providers';
import { modelsProviders } from './models.providers';

const tokenOf = (provider: Provider) => ('provide' in provider ? provider.provide : provider);

async function compiled() {
  const folder = mock<OfficeDataFolder>({
    globalPath: (...segments: string[]) => join(tmpdir(), 'cubo-di', 'global', ...segments),
  });
  return Test.createTestingModule({
    providers: [
      ...adaptersProviders,
      ...modelsProviders,
      { provide: OfficeDataFolder, useValue: folder },
      { provide: ConfigService, useValue: new ConfigService({ [OFFICE_CONFIG_TOKEN]: {} }) },
    ],
  }).compile();
}

describe('adapters providers', () => {
  describe('happy path', () => {
    it('resolves every adapter, repository and port binding from the data folder, the configuration and the model classes alone', async () => {
      // Arrange
      const module = await compiled();

      // Act
      const resolved = adaptersProviders.map((provider) => module.get(tokenOf(provider)));

      // Assert
      expect(resolved.every((instance) => instance !== undefined && instance !== null)).toBe(true);
      await module.close();
    });

    it('binds each transcript token to its own store, and the plain token to the tasks one', async () => {
      // Arrange
      const module = await compiled();

      // Act
      const task = module.get(TaskTranscriptStore);
      const chat = module.get(ChatTranscriptStore);
      const workshop = module.get(WorkshopTranscriptStore);
      const plain = module.get(TranscriptStore);

      // Assert
      expect(task).toBeInstanceOf(JsonTaskTranscriptStore);
      expect(chat).toBeInstanceOf(JsonChatTranscriptStore);
      expect(workshop).toBeInstanceOf(InMemoryTranscripts);
      expect(plain).toBe(task);
      await module.close();
    });

    it('binds the floor data folders port to the floor data files', async () => {
      // Arrange
      const module = await compiled();

      // Act
      const folders = module.get(FloorDataFolders);

      // Assert
      expect(folders).toBe(module.get(FloorDataFiles));
      await module.close();
    });

    it('picks the tool finder of the system the office runs on, and Linux’s for any other', () => {
      // Act
      const finders = [
        toolFinderFor('darwin', mock<ProgramRunner>()),
        toolFinderFor('win32', mock<ProgramRunner>()),
        toolFinderFor('linux', mock<ProgramRunner>()),
        toolFinderFor('freebsd', mock<ProgramRunner>()),
      ];

      // Assert
      expect(finders.map((finder) => finder.constructor)).toEqual([
        MacToolFinder,
        WindowsToolFinder,
        LinuxToolFinder,
        LinuxToolFinder,
      ]);
      expect(finders.map((finder) => finder.platform)).toEqual([
        'darwin',
        'win32',
        'linux',
        'linux',
      ]);
    });

    it('binds the tool ports to the adapters, and the finder to the one of this system', async () => {
      // Arrange
      const module = await compiled();

      // Act
      const runner = module.get(ProgramRunner);
      const versions = module.get(ToolVersions);
      const finder = module.get(ToolFinder);

      // Assert
      expect(runner).toBeInstanceOf(NodeProgramRunner);
      expect(versions).toBeInstanceOf(ProgramToolVersions);
      expect(finder.platform).toBe(toolFinderFor(process.platform, runner).platform);
      await module.close();
    });

    it.each([
      ['darwin', undefined, 'mac'],
      ['win32', undefined, 'windows'],
      ['linux', 'ID=ubuntu\nID_LIKE=debian', 'debian'],
      ['linux', 'ID=arch', 'none'],
      ['linux', undefined, 'none'],
      ['freebsd', 'ID=ubuntu', 'none'],
    ] as const)(
      'picks the installer of %s with os-release %j: %s',
      async (platform, release, expected) => {
        // Arrange
        const choices = {
          mac: mock<Installer>(),
          windows: mock<Installer>(),
          debian: mock<Installer>(),
          none: mock<Installer>(),
        };
        const host = mock<InstallHost>({ osRelease: async () => release });

        // Act
        const picked = await installerFor(platform, host, new OsRelease(), choices);

        // Assert
        expect(picked).toBe(choices[expected]);
      },
    );

    it('binds the installer port to the one of this system, and the install host to the system’s files', async () => {
      // Arrange
      const module = await compiled();

      // Act
      const installer = module.get(Installer);
      const host = module.get(InstallHost);

      // Assert
      expect(
        [MacInstaller, WindowsInstaller, DebianInstaller, NoInstaller].some(
          (type) => installer instanceof type,
        ),
      ).toBe(true);
      expect(host).toBeInstanceOf(NodeInstallHost);
      expect(module.get(ToolProposalsRepository)).toBeInstanceOf(JsonToolProposalsRepository);
      await module.close();
    });

    it('gives the classes other areas inject by name', async () => {
      // Arrange
      const module = await compiled();

      // Act
      const runtime = module.get(ACPAgentRuntime);
      const appChecks = module.get(AppCommands);
      const checkpoints = module.get(Checkpoints);

      // Assert
      expect(runtime).toBeInstanceOf(ACPAgentRuntime);
      expect(appChecks).toBeInstanceOf(AppCheckCommands);
      expect(checkpoints).toBeInstanceOf(FolderCheckpoints);
      await module.close();
    });
  });
});
