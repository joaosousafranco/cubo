import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';

import {
  answering,
  communicationTestingApp,
  describePassThroughCommands,
  runCommand,
} from '../../../../test/CommunicationTesting';
import { FloorNotFoundFailure } from '../../../domain/models/FloorNotFoundFailure';
import { InvalidSkillFailure } from '../../../domain/models/InvalidSkillFailure';
import { OracleFailure } from '../../../domain/models/OracleFailure';
import { SkillNotFoundFailure } from '../../../domain/models/SkillNotFoundFailure';
import { FloorLibraryService } from '../../../domain/services/floor-library-service/FloorLibraryService';
import { FolderSkills } from '../../../domain/services/folder-skills/FolderSkills';
import { SkillAdvisor } from '../../../domain/services/skill-advisor/SkillAdvisor';
import { SkillLibrary } from '../../../domain/services/skill-library/SkillLibrary';
import { SkillsController } from './skills.controller';

describe('SkillsController', () => {
  let app: INestApplication;
  let skills: SkillLibrary;
  let floorLibrary: FloorLibraryService;
  let folderSkills: FolderSkills;
  let skillAdvisor: SkillAdvisor;

  beforeEach(async () => {
    skills = mock<SkillLibrary>({
      add: vi.fn().mockReturnValue(Ok({ id: 'skill-1' })),
      update: answering(),
      remove: answering(),
      file: vi.fn().mockReturnValue(Ok('# Notes')),
      text: vi.fn().mockReturnValue(Ok('# Skill')),
    });
    floorLibrary = mock<FloorLibraryService>({ removeSkill: answering(), copySkill: answering() });
    folderSkills = mock<FolderSkills>({ list: vi.fn().mockResolvedValue(Ok([])) });
    skillAdvisor = mock<SkillAdvisor>({ suggest: vi.fn().mockResolvedValue(Ok(['tdd'])) });
    app = await communicationTestingApp({
      controllers: [SkillsController],
      providers: [
        { provide: SkillLibrary, useValue: skills },
        { provide: FloorLibraryService, useValue: floorLibrary },
        { provide: FolderSkills, useValue: folderSkills },
        { provide: SkillAdvisor, useValue: skillAdvisor },
      ],
    });
  });

  afterEach(async () => {
    await app.close();
  });

  describePassThroughCommands(
    () => app,
    [
      ['skills.update', { skillId: 'tdd', text: '---' }, () => skills.update, ['tdd', '---'], null],
      ['skills.remove', { skillId: 'tdd' }, () => skills.remove, ['tdd']],
      [
        'skills.remove',
        { skillId: 'tdd', floorId: 'floor-1' },
        () => floorLibrary.removeSkill,
        ['tdd', 'floor-1'],
      ],
      [
        'skills.copy',
        { skillId: 'tdd', floorId: 'floor-1' },
        () => floorLibrary.copySkill,
        ['tdd', 'floor-1'],
      ],
      [
        'skills.add',
        { text: '---', floorId: 'floor-1' },
        () => skills.add,
        ['---', 'floor-1'],
        { id: 'skill-1' },
      ],
      ['skills.text', { skillId: 'tdd' }, () => skills.text, ['tdd'], { text: '# Skill' }],
      [
        'skills.file',
        { skillId: 'tdd', path: 'notes.md' },
        () => skills.file,
        ['tdd', 'notes.md'],
        { text: '# Notes' },
      ],
      [
        'skills.folder',
        { floorId: 'floor-1' },
        () => folderSkills.list,
        ['floor-1'],
        { skills: [] },
      ],
      [
        'skills.suggest',
        { title: 'Tester' },
        () => skillAdvisor.suggest,
        [{ title: 'Tester' }],
        { skillIds: ['tdd'] },
      ],
    ],
  );

  describe('#skills.add', () => {
    describe('error handling', () => {
      it('answers why the skill could not be added', async () => {
        // Arrange
        vi.mocked(skills.add).mockReturnValue(Fail(new InvalidSkillFailure('No name.')));

        // Act
        const result = await runCommand(app, 'skills.add', { text: '---' });

        // Assert
        expect(result).toEqual({
          ok: false,
          failure: { name: 'InvalidSkillFailure', message: 'No name.' },
        });
      });
    });
  });

  describe('#skills.text', () => {
    describe('error handling', () => {
      it('answers why the text could not be read', async () => {
        // Arrange
        vi.mocked(skills.text).mockReturnValue(Fail(new SkillNotFoundFailure('nope')));

        // Act
        const result = await runCommand(app, 'skills.text', { skillId: 'nope' });

        // Assert
        expect(result).toEqual({
          ok: false,
          failure: { name: 'SkillNotFoundFailure', skillId: 'nope' },
        });
      });
    });
  });

  describe('#skills.file', () => {
    describe('error handling', () => {
      it('answers why the file could not be read', async () => {
        // Arrange
        vi.mocked(skills.file).mockReturnValue(Fail(new SkillNotFoundFailure('nope')));

        // Act
        const result = await runCommand(app, 'skills.file', { skillId: 'nope', path: 'notes.md' });

        // Assert
        expect(result).toEqual({
          ok: false,
          failure: { name: 'SkillNotFoundFailure', skillId: 'nope' },
        });
      });
    });
  });

  describe('#skills.folder', () => {
    describe('error handling', () => {
      it('answers why the folder could not be read', async () => {
        // Arrange
        vi.mocked(folderSkills.list).mockResolvedValue(Fail(new FloorNotFoundFailure('nope')));

        // Act
        const result = await runCommand(app, 'skills.folder', { floorId: 'nope' });

        // Assert
        expect(result).toEqual({
          ok: false,
          failure: { name: 'FloorNotFoundFailure', floorId: 'nope' },
        });
      });
    });
  });

  describe('#skills.suggest', () => {
    describe('error handling', () => {
      it('answers why no skills could be suggested', async () => {
        // Arrange
        vi.mocked(skillAdvisor.suggest).mockResolvedValue(Fail(new OracleFailure('No answer.')));

        // Act
        const result = await runCommand(app, 'skills.suggest', { title: 'Tester' });

        // Assert
        expect(result).toEqual({
          ok: false,
          failure: { name: 'OracleFailure', message: 'No answer.' },
        });
      });
    });
  });
});
