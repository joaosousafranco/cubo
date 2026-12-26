import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { aHarness } from '../../../../test/builders';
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
      ['harnesses.remove', { harnessId: 'h-1' }, () => harnesses.remove, ['h-1']],
      ['harnesses.signIns', {}, () => harnesses.signIns, []],
      ['harnesses.signOut', {}, () => harnesses.signOutEverywhere, []],
    ],
  );

  describe('answers that carry a harness', () => {
    const stored = aHarness({ id: 'h-1', env: { API_KEY: 'secret-value-123' } });

    it.each([
      ['harnesses.create', harness, () => harnesses.create, [harness]],
      [
        'harnesses.update',
        { harnessId: 'h-1', ...harness },
        () => harnesses.update,
        ['h-1', harness],
      ],
      [
        'harnesses.setEnvironment',
        { harnessId: 'h-1', env: { API_KEY: 'x' } },
        () => harnesses.setEnvironment,
        ['h-1', { API_KEY: 'x' }],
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
      ['harnesses.probe', { harnessId: 'h-1' }, () => harnesses.probe, ['h-1']],
      [
        'harnesses.authenticate',
        { harnessId: 'h-1', methodId: 'browser' },
        () => harnesses.authenticate,
        ['h-1', 'browser'],
      ],
    ])(
      '%s answers the harness by environment names, never values',
      async (name, body, method, args) => {
        // Arrange
        vi.mocked(method()).mockResolvedValue(Ok(stored));

        // Act
        const result = await runCommand(app, name, body);

        // Assert
        const { env: _env, ...rest } = stored;
        expect({
          result,
          leaksValue: JSON.stringify(result).includes('secret-value-123'),
          calls: vi.mocked(method()).mock.calls,
        }).toEqual({
          result: { ok: true, value: { ...rest, envNames: ['API_KEY'] } },
          leaksValue: false,
          calls: [args],
        });
      },
    );

    it('answers a failure as it is', async () => {
      // Arrange
      vi.mocked(harnesses.probe).mockResolvedValue(Fail(new HarnessNotFoundFailure('nope')));

      // Act
      const result = await runCommand(app, 'harnesses.probe', { harnessId: 'nope' });

      // Assert
      expect(result).toEqual({
        ok: false,
        failure: { name: 'HarnessNotFoundFailure', harnessId: 'nope' },
      });
    });
  });

  describe('a form-encoded body', () => {
    it('never runs a command: commands take JSON only', async () => {
      // Act
      const response = await request(app.getHttpServer())
        .post('/api/commands/harnesses.remove')
        .type('form')
        .send({ harnessId: 'h-1' });

      // Assert
      expect({ calls: vi.mocked(harnesses.remove).mock.calls, body: response.body }).toEqual({
        calls: [],
        body: { ok: false, failure: expect.objectContaining({ name: 'InvalidCommandFailure' }) },
      });
    });
  });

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
