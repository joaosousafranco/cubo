import { Fail, mock } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';

import {
  answering,
  communicationTestingApp,
  describePassThroughCommands,
  runCommand,
} from '../../../../test/CommunicationTesting';
import { HarnessNotFoundFailure } from '../../../domain/models/HarnessNotFoundFailure';
import { HarnessesService } from '../../../domain/services/harnesses-service/HarnessesService';
import { HarnessesController } from './harnesses.controller';

describe('HarnessesController', () => {
  let app: INestApplication;
  let harnesses: HarnessesService;

  beforeEach(async () => {
    harnesses = mock<HarnessesService>({
      create: answering(),
      update: answering(),
      setEnvironment: answering(),
      setTierMap: answering(),
      setCompaction: answering(),
      remove: answering(),
      probe: answering(),
      authenticate: answering(),
      signIns: answering(),
      signOut: answering(),
      signOutEverywhere: answering(),
    });
    app = await communicationTestingApp({
      controllers: [HarnessesController],
      providers: [{ provide: HarnessesService, useValue: harnesses }],
    });
  });

  afterEach(async () => {
    await app.close();
  });

  const harness = { name: 'Agent', command: 'agent-acp' };

  describePassThroughCommands(
    () => app,
    [
      ['harnesses.create', harness, () => harnesses.create, [harness]],
      [
        'harnesses.update',
        { harnessId: 'h-1', ...harness },
        () => harnesses.update,
        ['h-1', harness],
      ],
      [
        'harnesses.setEnvironment',
        { harnessId: 'h-1', env: { KEY: 'v' } },
        () => harnesses.setEnvironment,
        ['h-1', { KEY: 'v' }],
      ],
      [
        'harnesses.setTierMap',
        { harnessId: 'h-1', tierMap: { pro: 'big' } },
        () => harnesses.setTierMap,
        ['h-1', { pro: 'big' }],
      ],
      [
        'harnesses.setCompaction',
        { harnessId: 'h-1', compaction: { mode: 'off' } },
        () => harnesses.setCompaction,
        ['h-1', { mode: 'off' }],
      ],
      ['harnesses.remove', { harnessId: 'h-1' }, () => harnesses.remove, ['h-1']],
      ['harnesses.probe', { harnessId: 'h-1' }, () => harnesses.probe, ['h-1']],
      [
        'harnesses.authenticate',
        { harnessId: 'h-1', methodId: 'browser' },
        () => harnesses.authenticate,
        ['h-1', 'browser'],
      ],
      ['harnesses.signIns', {}, () => harnesses.signIns, []],
      ['harnesses.signOut', {}, () => harnesses.signOutEverywhere, []],
    ],
  );

  describe('#harnesses.signOut', () => {
    describe('happy path', () => {
      it('signs one harness out and reports it', async () => {
        // Act
        const result = await runCommand(app, 'harnesses.signOut', { harnessId: 'h-1' });

        // Assert
        expect({ result, calls: vi.mocked(harnesses.signOut).mock.calls }).toEqual({
          result: { ok: true, value: { signedOut: ['h-1'], failed: [] } },
          calls: [['h-1']],
        });
      });
    });

    describe('error handling', () => {
      it('answers why the harness could not sign out', async () => {
        // Arrange
        vi.mocked(harnesses.signOut).mockResolvedValue(Fail(new HarnessNotFoundFailure('nope')));

        // Act
        const result = await runCommand(app, 'harnesses.signOut', { harnessId: 'nope' });

        // Assert
        expect(result).toEqual({
          ok: false,
          failure: { name: 'HarnessNotFoundFailure', harnessId: 'nope' },
        });
      });
    });
  });
});
