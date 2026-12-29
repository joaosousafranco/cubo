import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';

import {
  answering,
  communicationTestingApp,
  describePassThroughCommands,
  runCommand,
} from '../../../../test/CommunicationTesting';
import { FloorNotFoundFailure } from '../../../domain/models/FloorNotFoundFailure';
import { Workshops } from '../../../domain/services/workshops/Workshops';
import { WorkshopsController } from './workshops.controller';

describe('WorkshopsController', () => {
  let app: INestApplication;
  let build: (fromConsole: boolean) => Promise<INestApplication>;
  let workshops: Workshops;

  beforeEach(async () => {
    workshops = mock<Workshops>({
      markNotFromConsole: vi.fn(),
      start: vi.fn().mockResolvedValue(Ok({ id: 'workshop-1' })),
      send: answering(),
      stop: answering(),
      answer: answering(),
      save: answering(),
      close: answering(),
    });
    build = (fromConsole) =>
      communicationTestingApp({
        fromConsole,
        controllers: [WorkshopsController],
        providers: [{ provide: Workshops, useValue: workshops }],
      });
    app = await build(true);
  });

  afterEach(async () => {
    await app.close();
  });

  describePassThroughCommands(
    () => app,
    [
      [
        'workshops.start',
        { kind: 'skill', text: 'A skill for tests', floorId: 'floor-1', targetId: 'tdd' },
        () => workshops.start,
        ['skill', 'A skill for tests', { floorId: 'floor-1', targetId: 'tdd' }],
        { id: 'workshop-1' },
      ],
      [
        'workshops.start',
        { kind: 'rule', text: 'A rule' },
        () => workshops.start,
        ['rule', 'A rule', {}],
        { id: 'workshop-1' },
      ],
      [
        'workshops.send',
        { workshopId: 'w-1', text: 'More' },
        () => workshops.send,
        ['w-1', 'More'],
      ],
      ['workshops.stop', { workshopId: 'w-1' }, () => workshops.stop, ['w-1']],
      [
        'workshops.answer',
        { workshopId: 'w-1', cardId: 'card-1', optionId: 'yes' },
        () => workshops.answer,
        ['w-1', 'card-1', 'yes'],
      ],
      ['workshops.save', { workshopId: 'w-1' }, () => workshops.save, ['w-1', undefined]],
      [
        'workshops.save',
        { workshopId: 'w-1', secrets: { 'sign-in': 'tok' } },
        () => workshops.save,
        ['w-1', { 'sign-in': 'tok' }],
      ],
      ['workshops.close', { workshopId: 'w-1' }, () => workshops.close, ['w-1']],
    ],
  );

  describe('#workshops.start', () => {
    describe('happy path', () => {
      it('hands the settings the user chose to the service', async () => {
        // Act
        const result = await runCommand(app, 'workshops.start', {
          kind: 'agentType',
          text: 'x',
          preferences: { defaultRunMode: 'streamlined', tools: [], skills: ['a', 'b'] },
        });

        // Assert
        expect({ result, calls: vi.mocked(workshops.start).mock.calls }).toEqual({
          result: { ok: true, value: { id: 'workshop-1' } },
          calls: [
            [
              'agentType',
              'x',
              { preferences: { defaultRunMode: 'streamlined', tools: [], skills: ['a', 'b'] } },
            ],
          ],
        });
      });

      it('refuses settings it does not know', async () => {
        // Act
        const result = await runCommand(app, 'workshops.start', {
          kind: 'agentType',
          text: 'x',
          preferences: { defaultRunMode: 'reckless' },
        });

        // Assert
        expect(result).toMatchObject({ ok: false });
      });
    });

    describe('error handling', () => {
      it('answers why the workshop could not start', async () => {
        // Arrange
        vi.mocked(workshops.start).mockResolvedValue(Fail(new FloorNotFoundFailure('nope')));

        // Act
        const result = await runCommand(app, 'workshops.start', {
          kind: 'skill',
          text: 'x',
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
  describe('a message that does not come from the console', () => {
    it('marks the conversation when workshops.start does not come from a paired console', async () => {
      // Arrange
      await app.close();
      app = await build(false);

      // Act
      await runCommand(app, 'workshops.start', { kind: 'agentType', text: 'A reviewer' });

      // Assert
      expect({
        marked: vi.mocked(workshops.markNotFromConsole).mock.calls,
        started: vi.mocked(workshops.start).mock.calls.length,
      }).toEqual({ marked: [['workshop-1']], started: 1 });
    });

    it('leaves the conversation unmarked when workshops.start comes from a paired console', async () => {
      // Act
      await runCommand(app, 'workshops.start', { kind: 'agentType', text: 'A reviewer' });

      // Assert
      expect(vi.mocked(workshops.markNotFromConsole).mock.calls).toEqual([]);
    });

    it('marks the conversation when workshops.send does not come from a paired console, before the message', async () => {
      // Arrange
      await app.close();
      app = await build(false);

      // Act
      await runCommand(app, 'workshops.send', { workshopId: 'workshop-1', text: 'More' });

      // Assert
      expect({
        marked: vi.mocked(workshops.markNotFromConsole).mock.calls,
        sent: vi.mocked(workshops.send).mock.calls.length,
      }).toEqual({ marked: [['workshop-1']], sent: 1 });
    });

    it('leaves the conversation unmarked when workshops.send comes from a paired console', async () => {
      // Act
      await runCommand(app, 'workshops.send', { workshopId: 'workshop-1', text: 'More' });

      // Assert
      expect(vi.mocked(workshops.markNotFromConsole).mock.calls).toEqual([]);
    });
  });
});
