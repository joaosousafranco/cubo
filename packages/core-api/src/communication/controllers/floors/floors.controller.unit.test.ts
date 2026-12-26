import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';

import {
  answering,
  communicationTestingApp,
  describePassThroughCommands,
  runCommand,
  SERVICE_VALUE,
} from '../../../../test/CommunicationTesting';
import { FloorNotFoundFailure } from '../../../domain/models/FloorNotFoundFailure';
import { InvalidRepeatFailure } from '../../../domain/models/InvalidRepeatFailure';
import { FloorBrowsers } from '../../../domain/services/floor-browsers/FloorBrowsers';
import { FloorChats } from '../../../domain/services/floor-chats/FloorChats';
import { FloorDirector } from '../../../domain/services/floor-director/FloorDirector';
import { FloorInterview } from '../../../domain/services/floor-interview/FloorInterview';
import { FloorTerminals } from '../../../domain/services/floor-terminals/FloorTerminals';
import { FloorsService } from '../../../domain/services/floors-service/FloorsService';
import { RulesService } from '../../../domain/services/rules-service/RulesService';
import { TaskRepeats } from '../../../domain/services/task-repeats/TaskRepeats';
import { TaskRunner } from '../../../domain/services/task-runner/TaskRunner';
import { UnknownCommandController } from '../unknown-command/unknown-command.controller';
import { FloorsController } from './floors.controller';

describe('FloorsController', () => {
  let app: INestApplication;
  let floors: FloorsService;
  let director: FloorDirector;
  let interview: FloorInterview;
  let runner: TaskRunner;
  let terminals: FloorTerminals;
  let browsers: FloorBrowsers;
  let chats: FloorChats;
  let rules: RulesService;
  let repeats: TaskRepeats;
  let build: (fromConsole: boolean) => Promise<INestApplication>;

  beforeEach(async () => {
    floors = mock<FloorsService>({
      open: answering(),
      rename: answering(),
      move: answering(),
      close: answering(),
      setStaffing: answering(),
      setAutonomy: answering(),
      setLibraryInProject: answering(),
      setTypeDial: answering(),
    });
    director = mock<FloorDirector>({ hire: answering() });
    interview = mock<FloorInterview>({
      read: answering(),
      propose: answering(),
      setUp: answering(),
      skip: answering(),
    });
    runner = mock<TaskRunner>({ pump: vi.fn() });
    terminals = mock<FloorTerminals>({ closeFloor: vi.fn() });
    browsers = mock<FloorBrowsers>({ closeFloor: vi.fn().mockResolvedValue(undefined) });
    chats = mock<FloorChats>({ closeFloor: vi.fn().mockResolvedValue(undefined) });
    rules = mock<RulesService>({ closeFloor: vi.fn() });
    repeats = mock<TaskRepeats>({ mayCloseFloor: vi.fn().mockReturnValue(Ok(undefined)) });
    build = (fromConsole) =>
      communicationTestingApp({
        fromConsole,
        controllers: [FloorsController, UnknownCommandController],
        providers: [
          { provide: FloorsService, useValue: floors },
          { provide: FloorDirector, useValue: director },
          { provide: FloorInterview, useValue: interview },
          { provide: TaskRunner, useValue: runner },
          { provide: FloorTerminals, useValue: terminals },
          { provide: FloorBrowsers, useValue: browsers },
          { provide: FloorChats, useValue: chats },
          { provide: RulesService, useValue: rules },
          { provide: TaskRepeats, useValue: repeats },
        ],
      });
    app = await build(true);
  });

  afterEach(async () => {
    await app.close();
  });

  const found = 'A Node service.';

  describePassThroughCommands(
    () => app,
    [
      [
        'floors.open',
        { path: '/work/billing', name: 'Billing' },
        () => floors.open,
        ['/work/billing', 'Billing'],
      ],
      [
        'floors.rename',
        { floorId: 'floor-1', name: 'Orders' },
        () => floors.rename,
        ['floor-1', 'Orders'],
      ],
      ['floors.move', { floorId: 'floor-1', to: 0 }, () => floors.move, ['floor-1', 0]],
      [
        'floors.setStaffing',
        { floorId: 'floor-1', autoHire: true },
        () => floors.setStaffing,
        ['floor-1', { autoHire: true }],
      ],
      [
        'floors.setStaffing',
        { floorId: 'floor-1', release: false, releaseAfterHours: 4 },
        () => floors.setStaffing,
        ['floor-1', {}],
      ],
      [
        'floors.setLibraryInProject',
        { floorId: 'floor-1', on: true },
        () => floors.setLibraryInProject,
        ['floor-1', true],
      ],
      [
        'floors.setAutonomy',
        { floorId: 'floor-1', preset: 'careful', planFirst: true },
        () => floors.setAutonomy,
        ['floor-1', { preset: 'careful', planFirst: true }],
      ],
      [
        'floors.setTypeDial',
        { floorId: 'floor-1', agentTypeId: 'tester', preset: 'careful' },
        () => floors.setTypeDial,
        ['floor-1', 'tester', 'careful'],
      ],
      ['floors.hireLead', { floorId: 'floor-1' }, () => director.hire, ['floor-1']],
      ['floors.interview', { floorId: 'floor-1' }, () => interview.read, ['floor-1']],
      [
        'floors.proposeTeam',
        { floorId: 'floor-1', found, answers: [] },
        () => interview.propose,
        ['floor-1', found, []],
      ],
      [
        'floors.skipInterview',
        { floorId: 'floor-1', found },
        () => interview.skip,
        ['floor-1', found],
      ],
    ],
  );

  describe('#floors.setLead', () => {
    describe('error handling', () => {
      it('is no command: a director is hired and stays until fired', async () => {
        // Act
        const result = await runCommand(app, 'floors.setLead', {
          floorId: 'floor-1',
          staffId: 'staff-1',
        });

        // Assert
        expect(result).toEqual({
          ok: false,
          failure: {
            name: 'UnknownCommandFailure',
            message: 'There is no command called floors.setLead.',
          },
        });
      });
    });
  });

  describe('#floors.close', () => {
    describe('happy path', () => {
      it('closes the floor, letting go of its shells, browsers, chats and rules first', async () => {
        // Arrange
        vi.mocked(floors.close).mockImplementation(async (_floorId, _deleteFolder, release) => {
          await release?.();
          return Ok(undefined);
        });

        // Act
        const result = await runCommand(app, 'floors.close', {
          floorId: 'floor-1',
          deleteFolder: true,
        });

        // Assert
        expect({
          result,
          close: vi.mocked(floors.close).mock.calls[0]?.slice(0, 2),
          released: [
            vi.mocked(terminals.closeFloor).mock.calls,
            vi.mocked(browsers.closeFloor).mock.calls,
            vi.mocked(chats.closeFloor).mock.calls,
            vi.mocked(rules.closeFloor).mock.calls,
          ],
        }).toEqual({
          result: { ok: true, value: null },
          close: ['floor-1', true],
          released: [[['floor-1']], [['floor-1']], [['floor-1']], [['floor-1']]],
        });
      });

      it('keeps the folder unless asked to delete it', async () => {
        // Act
        await runCommand(app, 'floors.close', { floorId: 'floor-1' });

        // Assert
        expect(vi.mocked(floors.close).mock.calls[0]?.slice(0, 2)).toEqual(['floor-1', false]);
      });
    });

    describe('error handling', () => {
      it('is refused to an agent when the floor holds an automation that starts on events', async () => {
        // Arrange
        const held = new InvalidRepeatFailure('Only the user.');
        vi.mocked(repeats.mayCloseFloor).mockReturnValue(Fail(held));
        const agent = await build(false);

        // Act
        const result = await runCommand(agent, 'floors.close', { floorId: 'floor-1' });
        await agent.close();

        // Assert
        expect({
          result,
          asked: vi.mocked(repeats.mayCloseFloor).mock.calls,
          closes: vi.mocked(floors.close).mock.calls,
        }).toEqual({
          result: expect.objectContaining({ ok: false }),
          asked: [['floor-1', 'agent']],
          closes: [],
        });
      });

      it('is left to the user from the console when the floor holds one', async () => {
        // Arrange
        vi.mocked(repeats.mayCloseFloor).mockReturnValue(Fail(new InvalidRepeatFailure('x')));

        // Act
        await runCommand(app, 'floors.close', { floorId: 'floor-1' });

        // Assert
        expect(vi.mocked(repeats.mayCloseFloor).mock.calls).toEqual([['floor-1', 'user']]);
      });

      it('answers why the floor could not close', async () => {
        // Arrange
        vi.mocked(floors.close).mockResolvedValue(Fail(new FloorNotFoundFailure('nope')));

        // Act
        const result = await runCommand(app, 'floors.close', { floorId: 'nope' });

        // Assert
        expect(result).toEqual({
          ok: false,
          failure: { name: 'FloorNotFoundFailure', floorId: 'nope' },
        });
      });
    });
  });

  describe('#floors.setUp', () => {
    describe('happy path', () => {
      it('sets the team up and lets the runner start the work it can', async () => {
        // Arrange
        const team = { hires: [], autonomy: { preset: 'careful', reason: 'New here.' } };

        // Act
        const result = await runCommand(app, 'floors.setUp', { floorId: 'floor-1', team, found });

        // Assert
        expect({
          result,
          setUp: vi.mocked(interview.setUp).mock.calls,
          pumped: vi.mocked(runner.pump).mock.calls.length,
        }).toEqual({
          result: { ok: true, value: SERVICE_VALUE },
          setUp: [['floor-1', team, found]],
          pumped: 1,
        });
      });
    });
  });
});
