import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mock } from '@jsfsi-core/ts-crossplatform';
import type { Provider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { ACPAgentRuntime } from '../../adapters/acp-agent-runtime/ACPAgentRuntime';
import { AppCheckCommands } from '../../adapters/app-check-commands/AppCheckCommands';
import { FolderCheckpoints } from '../../adapters/folder-checkpoints/FolderCheckpoints';
import { NodeProgramRunner } from '../../adapters/node-program-runner/NodeProgramRunner';
import { LinuxToolFinder } from '../../adapters/path-tool-finder/LinuxToolFinder';
import { MacToolFinder } from '../../adapters/path-tool-finder/MacToolFinder';
import { WindowsToolFinder } from '../../adapters/path-tool-finder/WindowsToolFinder';
import { ProgramToolVersions } from '../../adapters/program-tool-versions/ProgramToolVersions';
import { AppCommands } from '../../domain/ports/AppCommands';
import { ChatTranscriptStore } from '../../domain/ports/ChatTranscriptStore';
import { Checkpoints } from '../../domain/ports/Checkpoints';
import { FloorDataFolders } from '../../domain/ports/FloorDataFolders';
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
import { OFFICE_CONFIG_TOKEN } from '../office-configuration.service';
import { OfficeDataFolder } from '../office-data-folder/OfficeDataFolder';
import { adaptersProviders, toolFinderFor } from './adapters.providers';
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
        toolFinderFor('darwin'),
        toolFinderFor('win32'),
        toolFinderFor('linux'),
        toolFinderFor('freebsd'),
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
      expect(finder.platform).toBe(toolFinderFor(process.platform).platform);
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
