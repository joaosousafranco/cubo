import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import { ConfigService } from '@nestjs/config';

import type { AccessTokenFile } from '../../adapters/access-token-file/AccessTokenFile';
import type { BrowserLauncher } from '../../adapters/browser-launcher/BrowserLauncher';
import type { OfficeEventHub } from '../../communication/gateways/events/OfficeEventHub';
import type { ToolGrants } from '../../communication/tools/tool-grants/ToolGrants';
import type { ConsoleOrigins } from '../../domain/models/ConsoleOrigins';
import type { OfficeAddresses } from '../../domain/models/OfficeAddresses';
import { StorageFailure } from '../../domain/models/StorageFailure';
import type { AgentRuntime } from '../../domain/ports/AgentRuntime';
import type { ConsoleLinkChannel } from '../../domain/ports/ConsoleLinkChannel';
import type { ScratchSpace } from '../../domain/ports/ScratchSpace';
import type { ConsolePairing } from '../../domain/services/console-pairing/ConsolePairing';
import type { FloorBrowsers } from '../../domain/services/floor-browsers/FloorBrowsers';
import type { FloorChats } from '../../domain/services/floor-chats/FloorChats';
import type { FloorTerminals } from '../../domain/services/floor-terminals/FloorTerminals';
import type { OfficeOracle } from '../../domain/services/office-oracle/OfficeOracle';
import type { TaskJournal } from '../../domain/services/task-journal/TaskJournal';
import type { TaskRunner } from '../../domain/services/task-runner/TaskRunner';
import type { TaskTurns } from '../../domain/services/task-turns/TaskTurns';
import type { Workshops } from '../../domain/services/workshops/Workshops';
import type { DataFolderProblem } from '../data-folder-problem/DataFolderProblem';
import { OFFICE_CONFIG_TOKEN, type OfficeConfig } from '../office-configuration.service';
import type { OfficeLoading } from '../office-loading/OfficeLoading';
import type { OfficeRoutines } from '../office-routines/OfficeRoutines';
import { OfficeLifecycle } from './OfficeLifecycle';

const TOKEN = 'a'.repeat(32);

type Setup = {
  readonly config?: Partial<OfficeConfig>;
  readonly load?: OfficeLoading['load'];
  readonly token?: AccessTokenFile['token'];
  readonly keyboard?: boolean;
  readonly showsLinks?: boolean;
};

function lifecycle({
  config = {},
  load = async () => Ok(undefined),
  token = async () => TOKEN,
  keyboard = false,
  showsLinks = true,
}: Setup = {}) {
  const calls: string[] = [];
  const step = (name: string) => (): void => {
    calls.push(name);
  };
  const asyncStep = (name: string) => async (): Promise<void> => {
    calls.push(name);
  };
  const officeConfig: OfficeConfig = {
    CUBO_DATA_DIR: '/data',
    CUBO_HOST: '127.0.0.1',
    CUBO_DEV: false,
    CUBO_OPEN: false,
    CUBO_ORIGINS: [],
    CUBO_REMOTE_EVENTS: false,
    ...config,
  };
  const routines = mock<OfficeRoutines>({
    start: vi.fn(asyncStep('routines.start')),
    stop: vi.fn(step('routines')),
  });
  const launcher = mock<BrowserLauncher>({ open: vi.fn() });
  const grants = mock<ToolGrants>({ listen: vi.fn() });
  const requests: Array<() => void> = [];
  const channel = mock<ConsoleLinkChannel>({
    keyboard,
    showsLinks,
    onRequest: vi.fn((listener: () => void) => void requests.push(listener)),
    send: vi.fn(),
  });
  const problem = mock<DataFolderProblem>({ describe: vi.fn(() => 'Cubo cannot use /data.') });
  const addresses = mock<OfficeAddresses>({ listening: vi.fn() });
  const origins = mock<ConsoleOrigins>({ listen: vi.fn() });
  let minted = 0;
  const pairing = mock<ConsolePairing>({ mintCode: vi.fn(() => `code-${++minted}`) });
  const office = new OfficeLifecycle(
    new ConfigService({ [OFFICE_CONFIG_TOKEN]: officeConfig }),
    mock<OfficeLoading>({
      load: vi.fn(() => {
        calls.push('load');
        return load();
      }),
    }),
    routines,
    mock<AccessTokenFile>({ token: vi.fn(token) }),
    launcher,
    problem,
    grants,
    mock<FloorTerminals>({ shutdown: vi.fn(step('terminals')) }),
    mock<FloorBrowsers>({ shutdown: vi.fn(asyncStep('browsers')) }),
    mock<FloorChats>({ shutdown: vi.fn(asyncStep('chats')) }),
    mock<Workshops>({ shutdown: vi.fn(asyncStep('workshops')) }),
    mock<TaskRunner>({ shutdown: vi.fn(asyncStep('runner')) }),
    mock<OfficeOracle>({ shutdown: vi.fn(asyncStep('oracle')) }),
    mock<TaskTurns>({ settle: vi.fn(asyncStep('turns')) }),
    mock<AgentRuntime>({
      shutdown: vi.fn(asyncStep('runtime')),
      stopChecks: vi.fn(asyncStep('stop checks')),
    }),
    mock<TaskJournal>({ flush: vi.fn(asyncStep('journal')) }),
    mock<OfficeEventHub>({ flush: vi.fn(asyncStep('hub')) }),
    addresses,
    channel,
    origins,
    pairing,
    mock<ScratchSpace>({ clear: vi.fn(asyncStep('scratch.clear')) }),
  );
  return {
    office,
    calls,
    routines,
    launcher,
    grants,
    problem,
    addresses,
    channel,
    origins,
    pairing,
    ask: () => {
      for (const request of requests) request();
    },
  };
}

describe('OfficeLifecycle', () => {
  describe('happy path', () => {
    it('stops the checks under way when it is about to stop', async () => {
      // Arrange
      const { office, calls } = lifecycle();

      // Act
      await office.interrupt();

      // Assert
      expect(calls).toEqual(['stop checks']);
    });

    it('loads the office, reads its token and starts its routines', async () => {
      // Arrange
      const { office, calls } = lifecycle();

      // Act
      const result = await office.start();

      // Assert
      expect({ result, calls }).toEqual({
        result: Ok(undefined),
        calls: ['scratch.clear', 'load', 'routines.start'],
      });
    });

    it('tells the person what to do about the data folder, for this platform', () => {
      // Arrange
      const { office, problem } = lifecycle({ config: { CUBO_DATA_DIR: '/my/data' } });
      const failure = new StorageFailure(new Error('EACCES'));

      // Act
      const message = office.problem(failure);

      // Assert
      expect({ message, calls: vi.mocked(problem.describe).mock.calls }).toEqual({
        message: 'Cubo cannot use /data.',
        calls: [['/my/data', failure, process.platform]],
      });
    });

    it.each([
      [false, [4517]],
      [true, [4517, 4518]],
    ])(
      'tells the office’s addresses its port, and the console’s in development (%s)',
      async (dev, ports) => {
        // Arrange
        const { office, addresses } = lifecycle({
          config: { CUBO_DEV: dev, CUBO_HOST: 'office.lan' },
        });
        await office.start();

        // Act
        office.listening({ host: 'office.lan', port: 4517 });

        // Assert
        expect(vi.mocked(addresses.listening).mock.calls).toEqual([[ports, ['office.lan']]]);
      },
    );

    it.each([
      ['127.0.0.1', '127.0.0.1'],
      ['localhost', '127.0.0.1'],
      ['0.0.0.0', '127.0.0.1'],
      ['::', '127.0.0.1'],
      ['::1', '[::1]'],
      ['192.168.1.5', '192.168.1.5'],
      ['fe80::1', '[fe80::1]'],
    ])('gives agents the tools on %s at %s', async (host, toolsHost) => {
      // Arrange
      const { office, grants } = lifecycle();
      await office.start();

      // Act
      office.listening({ host, port: 4517 });

      // Assert
      expect(vi.mocked(grants.listen).mock.calls).toEqual([[`http://${toolsHost}:4517/mcp`]]);
    });

    it('links the person to the loopback address with a launch code, never the token, when only this computer may reach it', async () => {
      // Arrange
      const { office } = lifecycle();
      await office.start();

      // Act
      const lines = office.listening({ host: 'localhost', port: 4517 });

      // Assert
      expect({ lines, leaksToken: lines.join('').includes(TOKEN) }).toEqual({
        lines: ['Cubo is running at http://127.0.0.1:4517/#pair=code-1'],
        leaksToken: false,
      });
    });

    it.each([
      ['0.0.0.0', '0.0.0.0'],
      ['fe80::1', '[fe80::1]'],
    ])(
      'links the person to %s and warns of remote access when it listens beyond this computer',
      async (host, shown) => {
        // Arrange
        const { office } = lifecycle({ config: { CUBO_HOST: host } });
        await office.start();

        // Act
        const lines = office.listening({ host, port: 4517 });

        // Assert
        expect(lines).toEqual([
          `Cubo is running at http://${shown}:4517/#pair=code-1`,
          'Remote access is on: anyone who has this link can run agents on this computer.',
        ]);
      },
    );

    it('warns that other computers may send events when remote access and remote senders are both on', async () => {
      // Arrange
      const { office } = lifecycle({ config: { CUBO_HOST: '0.0.0.0', CUBO_REMOTE_EVENTS: true } });
      await office.start();

      // Act
      const lines = office.listening({ host: '0.0.0.0', port: 4517 });

      // Assert
      expect(lines).toEqual([
        'Cubo is running at http://0.0.0.0:4517/#pair=code-1',
        'Remote access is on: anyone who has this link can run agents on this computer.',
        'Remote event senders are on: a program on another computer that holds the secret and the signing key of an event source can start work here. Over plain HTTP the secret and the event’s content can be read on the network, and signing does not encrypt them.',
      ]);
    });

    it('links to the console Vite serves, one port up, in development', async () => {
      // Arrange
      const { office, grants } = lifecycle({ config: { CUBO_DEV: true } });
      await office.start();

      // Act
      const lines = office.listening({ host: '127.0.0.1', port: 4517 });

      // Assert
      expect({ lines, tools: vi.mocked(grants.listen).mock.calls }).toEqual({
        lines: [`Cubo is running at http://127.0.0.1:4518/#pair=code-1`],
        tools: [['http://127.0.0.1:4517/mcp']],
      });
    });

    it.each([
      [{ CUBO_OPEN: true, CUBO_DEV: false }, [['http://127.0.0.1:4517/#pair=code-2']]],
      [{ CUBO_OPEN: true, CUBO_DEV: true }, []],
      [{ CUBO_OPEN: false, CUBO_DEV: false }, []],
    ])(
      'opens the browser only when asked to and not in development (%o)',
      async (config, opened) => {
        // Arrange
        const { office, launcher } = lifecycle({ config });
        await office.start();

        // Act
        office.listening({ host: '127.0.0.1', port: 4517 });

        // Assert
        expect(vi.mocked(launcher.open).mock.calls).toEqual(opened);
      },
    );

    it('opens the browser with a code of its own, not the one the printed link holds', async () => {
      // Arrange
      const { office, launcher } = lifecycle({ config: { CUBO_OPEN: true } });
      await office.start();

      // Act
      const lines = office.listening({ host: '127.0.0.1', port: 4517 });

      // Assert
      expect({ lines, opened: vi.mocked(launcher.open).mock.calls }).toEqual({
        lines: ['Cubo is running at http://127.0.0.1:4517/#pair=code-1'],
        opened: [['http://127.0.0.1:4517/#pair=code-2']],
      });
    });

    it('writes no code, opens no browser and mints no link at the start where agents can read the terminal', async () => {
      // Arrange
      const { office, launcher, pairing } = lifecycle({
        config: { CUBO_OPEN: true },
        showsLinks: false,
      });
      await office.start();

      // Act
      const lines = office.listening({ host: '127.0.0.1', port: 4517 });

      // Assert
      expect({
        lines,
        opened: vi.mocked(launcher.open).mock.calls,
        minted: vi.mocked(pairing.mintCode).mock.calls,
      }).toEqual({
        lines: [
          'Cubo is running at http://127.0.0.1:4517/',
          'This terminal belongs to the office, where agents can read what is printed, so no console link is shown here. Open the console from the Cubo app, or start Cubo in your own terminal.',
        ],
        opened: [],
        minted: [],
      });
    });

    it('tells the pairing which origins the console is served from', async () => {
      // Arrange
      const { office, origins } = lifecycle({
        config: { CUBO_DEV: true, CUBO_ORIGINS: ['https://office.example'] },
      });
      await office.start();

      // Act
      office.listening({ host: '127.0.0.1', port: 4517 });

      // Assert
      expect(vi.mocked(origins.listen).mock.calls).toEqual([
        [{ host: '127.0.0.1', port: 4517 }, true, ['https://office.example']],
      ]);
    });

    it('gives the person a link to this office each time they ask for one over their channel', async () => {
      // Arrange
      const { office, channel, ask } = lifecycle({ config: { CUBO_DEV: true } });
      await office.start();
      office.listening({ host: '127.0.0.1', port: 4517 });

      // Act
      ask();
      ask();

      // Assert
      expect(vi.mocked(channel.send).mock.calls).toEqual([
        ['http://127.0.0.1:4518/#pair=code-2'],
        ['http://127.0.0.1:4518/#pair=code-3'],
      ]);
    });

    it('links a new request to the address the office listens on beyond this computer', async () => {
      // Arrange
      const { office, channel, ask } = lifecycle({ config: { CUBO_HOST: 'fe80::1' } });
      await office.start();
      office.listening({ host: 'fe80::1', port: 4517 });

      // Act
      ask();

      // Assert
      expect(vi.mocked(channel.send).mock.calls).toEqual([['http://[fe80::1]:4517/#pair=code-2']]);
    });

    it('answers no request before the office listens', async () => {
      // Arrange
      const { office, channel } = lifecycle();
      await office.start();

      // Act
      const requested = vi.mocked(channel.onRequest).mock.calls;

      // Assert
      expect(requested).toEqual([]);
    });

    it('says Enter asks for a new link only where the terminal does', async () => {
      // Arrange
      const typed = lifecycle({ keyboard: true });
      const quiet = lifecycle();
      await typed.office.start();
      await quiet.office.start();

      // Act
      const withKeyboard = typed.office.listening({ host: '127.0.0.1', port: 4517 });
      const withoutKeyboard = quiet.office.listening({ host: '127.0.0.1', port: 4517 });

      // Assert
      expect({ withKeyboard, withoutKeyboard }).toEqual({
        withKeyboard: [
          'Cubo is running at http://127.0.0.1:4517/#pair=code-1',
          'Press Enter for a new console link.',
        ],
        withoutKeyboard: ['Cubo is running at http://127.0.0.1:4517/#pair=code-1'],
      });
    });

    it('stops the routines, closes every agent, terminal and browser, and only then writes everything down', async () => {
      // Arrange
      const { office, calls } = lifecycle();

      // Act
      await office.stop();

      // Assert
      expect(calls).toEqual([
        'routines',
        'terminals',
        'browsers',
        'chats',
        'workshops',
        'runner',
        'oracle',
        'turns',
        'runtime',
        'journal',
        'hub',
      ]);
    });
  });

  describe('error handling', () => {
    it('does not start when the office cannot be loaded', async () => {
      // Arrange
      const failure = new StorageFailure(new Error('EACCES'));
      const { office, routines } = lifecycle({ load: async () => Fail(failure) });

      // Act
      const result = await office.start();

      // Assert
      expect({ result, routines: vi.mocked(routines.start).mock.calls.length }).toEqual({
        result: Fail(failure),
        routines: 0,
      });
    });

    it('turns a loading that throws into a storage failure', async () => {
      // Arrange
      const error = new Error('EIO');
      const { office } = lifecycle({ load: () => Promise.reject(error) });

      // Act
      const result = await office.start();

      // Assert
      expect(result).toEqual(Fail(new StorageFailure(error)));
    });

    it('does not start when the token file cannot be read or written', async () => {
      // Arrange
      const error = new Error('EACCES');
      const { office, routines } = lifecycle({ token: () => Promise.reject(error) });

      // Act
      const result = await office.start();

      // Assert
      expect({ result, routines: vi.mocked(routines.start).mock.calls.length }).toEqual({
        result: Fail(new StorageFailure(error)),
        routines: 0,
      });
    });
  });
});
