import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';
import { anAgentType } from '../../../../test/builders';
import {
  answering,
  communicationTestingApp,
  describePassThroughCommands,
  runCommand,
} from '../../../../test/CommunicationTesting';
import { AgentTypeNotFoundFailure } from '../../../domain/models/AgentTypeNotFoundFailure';
import { FloorNotFoundFailure } from '../../../domain/models/FloorNotFoundFailure';
import { AgentTypesService } from '../../../domain/services/agent-types-service/AgentTypesService';
import { FloorLibraryService } from '../../../domain/services/floor-library-service/FloorLibraryService';
import { FolderSkills } from '../../../domain/services/folder-skills/FolderSkills';
import { AgentTypesController } from './agent-types.controller';

describe('AgentTypesController', () => {
  let app: INestApplication;
  let agentTypes: AgentTypesService;
  let floorLibrary: FloorLibraryService;
  let folderSkills: FolderSkills;

  beforeEach(async () => {
    agentTypes = mock<AgentTypesService>({
      create: answering(),
      update: answering(),
      setModel: answering(),
      remove: answering(),
      saveManifest: vi.fn().mockResolvedValue(Ok(anAgentType({ id: 'saved' }))),
    });
    floorLibrary = mock<FloorLibraryService>({
      removeType: answering(),
      copyType: vi.fn().mockResolvedValue(Ok(anAgentType({ id: 'copy' }))),
    });
    folderSkills = mock<FolderSkills>({ agentTypes: vi.fn().mockResolvedValue(Ok([])) });
    app = await communicationTestingApp({
      controllers: [AgentTypesController],
      providers: [
        { provide: AgentTypesService, useValue: agentTypes },
        { provide: FloorLibraryService, useValue: floorLibrary },
        { provide: FolderSkills, useValue: folderSkills },
      ],
    });
  });

  afterEach(async () => {
    await app.close();
  });

  describePassThroughCommands(
    () => app,
    [
      [
        'agentTypes.create',
        { floorId: 'floor-1', title: 'Tester', defaultRunMode: 'plan' },
        () => agentTypes.create,
        [{ title: 'Tester', defaultRunMode: 'plan' }, 'floor-1'],
      ],
      [
        'agentTypes.update',
        { agentTypeId: 'tester', title: 'QA', defaultRunMode: 'plan' },
        () => agentTypes.update,
        ['tester', { title: 'QA', defaultRunMode: 'plan' }],
      ],
      [
        'agentTypes.setModel',
        { agentTypeId: 'tester', model: 'pro' },
        () => agentTypes.setModel,
        ['tester', 'pro'],
      ],
      ['agentTypes.remove', { agentTypeId: 'tester' }, () => agentTypes.remove, ['tester']],
      [
        'agentTypes.remove',
        { agentTypeId: 'tester', floorId: 'floor-1' },
        () => floorLibrary.removeType,
        ['tester', 'floor-1'],
      ],
    ],
  );

  describe('#agentTypes.saveManifest', () => {
    describe('happy path', () => {
      it('saves the manifest and answers with the type’s id', async () => {
        // Act
        const result = await runCommand(app, 'agentTypes.saveManifest', {
          text: '---',
          floorId: 'floor-1',
        });

        // Assert
        expect({ result, calls: vi.mocked(agentTypes.saveManifest).mock.calls }).toEqual({
          result: { ok: true, value: { id: 'saved' } },
          calls: [['---', undefined, 'floor-1']],
        });
      });
    });

    describe('error handling', () => {
      it('answers why the manifest could not be saved', async () => {
        // Arrange
        vi.mocked(agentTypes.saveManifest).mockResolvedValue(
          Fail(new AgentTypeNotFoundFailure('nope')),
        );

        // Act
        const result = await runCommand(app, 'agentTypes.saveManifest', {
          text: '---',
          agentTypeId: 'nope',
        });

        // Assert
        expect(result).toEqual({
          ok: false,
          failure: { name: 'AgentTypeNotFoundFailure', agentTypeId: 'nope' },
        });
      });
    });
  });

  describe('#agentTypes.copy', () => {
    describe('happy path', () => {
      it('copies the type to the floor and answers with the copy’s id', async () => {
        // Act
        const result = await runCommand(app, 'agentTypes.copy', {
          agentTypeId: 'tester',
          floorId: 'floor-1',
        });

        // Assert
        expect({ result, calls: vi.mocked(floorLibrary.copyType).mock.calls }).toEqual({
          result: { ok: true, value: { id: 'copy' } },
          calls: [['tester', 'floor-1']],
        });
      });
    });

    describe('error handling', () => {
      it('answers why the type could not be copied', async () => {
        // Arrange
        vi.mocked(floorLibrary.copyType).mockResolvedValue(Fail(new FloorNotFoundFailure('nope')));

        // Act
        const result = await runCommand(app, 'agentTypes.copy', {
          agentTypeId: 'tester',
          floorId: 'nope',
        });

        // Assert
        expect(result).toEqual({
          ok: false,
          failure: { name: 'FloorNotFoundFailure', floorId: 'nope' },
        });
      });
    });
  });

  describe('#agentTypes.folder', () => {
    const reviewer = {
      id: 'reviewer',
      description: 'Reviews.',
      instructions: 'Review.',
      path: 'agents/reviewer.md',
    };

    describe('happy path', () => {
      it('answers with the types the floor’s folder brings', async () => {
        // Arrange
        vi.mocked(folderSkills.agentTypes).mockResolvedValue(Ok([reviewer]));

        // Act
        const result = await runCommand(app, 'agentTypes.folder', { floorId: 'floor-1' });

        // Assert
        expect({ result, calls: vi.mocked(folderSkills.agentTypes).mock.calls }).toEqual({
          result: { ok: true, value: { agentTypes: [reviewer] } },
          calls: [['floor-1']],
        });
      });
    });

    describe('error handling', () => {
      it('answers why the folder could not be read', async () => {
        // Arrange
        vi.mocked(folderSkills.agentTypes).mockResolvedValue(
          Fail(new FloorNotFoundFailure('nope')),
        );

        // Act
        const result = await runCommand(app, 'agentTypes.folder', { floorId: 'nope' });

        // Assert
        expect(result).toEqual({
          ok: false,
          failure: { name: 'FloorNotFoundFailure', floorId: 'nope' },
        });
      });
    });
  });
});
