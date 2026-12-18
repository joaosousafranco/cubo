import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';

import {
  answering,
  communicationTestingApp,
  describePassThroughCommands,
  runCommand,
} from '../../../../test/CommunicationTesting';
import { SkillSourceNotFoundFailure } from '../../../domain/models/SkillSourceNotFoundFailure';
import { StorageFailure } from '../../../domain/models/StorageFailure';
import { SkillSources } from '../../../domain/services/skill-sources/SkillSources';
import { SkillSourcesController } from './skill-sources.controller';

describe('SkillSourcesController', () => {
  let app: INestApplication;
  let skillSources: SkillSources;

  beforeEach(async () => {
    skillSources = mock<SkillSources>({
      add: vi.fn().mockResolvedValue(Ok({ id: 'source-1' })),
      remove: answering(),
      update: answering(),
      sync: answering(),
      syncAll: vi.fn().mockResolvedValue([Ok(undefined), Ok(undefined)]),
      browse: vi.fn().mockResolvedValue(Ok([])),
      install: answering(),
    });
    app = await communicationTestingApp({
      controllers: [SkillSourcesController],
      providers: [{ provide: SkillSources, useValue: skillSources }],
    });
  });

  afterEach(async () => {
    await app.close();
  });

  describePassThroughCommands(
    () => app,
    [
      [
        'skillSources.add',
        { kind: 'git', url: 'https://example.test/skills.git', ref: 'main' },
        () => skillSources.add,
        ['git', 'https://example.test/skills.git', { ref: 'main' }],
        { id: 'source-1' },
      ],
      ['skillSources.remove', { sourceId: 'source-1' }, () => skillSources.remove, ['source-1']],
      [
        'skillSources.update',
        { sourceId: 'source-1', name: 'Team' },
        () => skillSources.update,
        ['source-1', { name: 'Team' }],
        null,
      ],
      ['skillSources.sync', { sourceId: 'source-1' }, () => skillSources.sync, ['source-1']],
      ['skillSources.sync', {}, () => skillSources.syncAll, [], { synced: 2 }],
      [
        'skillSources.browse',
        { sourceId: 'source-1' },
        () => skillSources.browse,
        ['source-1'],
        { skills: [] },
      ],
      [
        'skillSources.install',
        { sourceId: 'source-1', ref: 'tdd' },
        () => skillSources.install,
        ['source-1', 'tdd'],
      ],
    ],
  );

  describe('#skillSources.add', () => {
    describe('error handling', () => {
      it('answers why the source could not be added', async () => {
        // Arrange
        vi.mocked(skillSources.add).mockResolvedValue(Fail(new StorageFailure('disk')));

        // Act
        const result = await runCommand(app, 'skillSources.add', { kind: 'git', url: 'x' });

        // Assert
        expect(result).toEqual({ ok: false, failure: { name: 'StorageFailure', message: 'disk' } });
      });
    });
  });

  describe('#skillSources.browse', () => {
    describe('error handling', () => {
      it('answers why the source could not be browsed', async () => {
        // Arrange
        vi.mocked(skillSources.browse).mockResolvedValue(
          Fail(new SkillSourceNotFoundFailure('nope')),
        );

        // Act
        const result = await runCommand(app, 'skillSources.browse', { sourceId: 'nope' });

        // Assert
        expect(result).toEqual({
          ok: false,
          failure: { name: 'SkillSourceNotFoundFailure', sourceId: 'nope' },
        });
      });
    });
  });
});
