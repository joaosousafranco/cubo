import { COMMAND_APPROVAL } from '@cubo/contract/contract/CommandApproval';
import { COMMANDS, type CommandName, type CommandResult } from '@cubo/contract/contract/Commands';
import { mock } from '@jsfsi-core/ts-crossplatform';
import { Controller, type INestApplication, Post } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import request from 'supertest';

import { communicationTestingApp } from '../../../../test/CommunicationTesting';
import { ConsoleOrigins } from '../../../domain/models/ConsoleOrigins';
import { type ApprovalRecord, SecurityLog } from '../../../domain/ports/SecurityLog';
import { ConsolePairing } from '../../../domain/services/console-pairing/ConsolePairing';
import { Command, CommandsController } from '../../controllers/commands/command.decorator';
import { ConsoleKeyGuard } from './ConsoleKeyGuard';
import { FromConsole } from './from-console.decorator';
import { NeedsConsoleKey } from './needs-console-key.decorator';

const CONSOLE = 'http://127.0.0.1:4517';
const GOOD_KEY = 'good-key';
const TOKEN = 'secret-token';

const served = vi.fn<(name: string) => void>();

/** One handler per command name that needs the key (or key when looser), and one plain command that reports who asked. */
@CommandsController()
class KeyedCommands {
  @Command('rules.update')
  rule(): CommandResult {
    served('rules.update');
    return { ok: true, value: null };
  }

  @Command('tasks.create')
  create(): CommandResult {
    served('tasks.create');
    return { ok: true, value: null };
  }

  @Command('tasks.send')
  send(@FromConsole() fromConsole: boolean): CommandResult {
    return { ok: true, value: fromConsole };
  }
}

const KEYED_NAMES = (Object.keys(COMMANDS) as CommandName[]).filter(
  (name) => COMMAND_APPROVAL[name] === 'key',
);

/** One handler for each command that always needs the key, made the way `@Command` marks a written one. */
@CommandsController()
class EveryKeyedCommand {}
for (const name of KEYED_NAMES) {
  const method = name.replace('.', '_');
  Object.defineProperty(EveryKeyedCommand.prototype, method, {
    value: (): CommandResult => {
      served(name);
      return { ok: true, value: null };
    },
  });
  Command(name)(
    EveryKeyedCommand.prototype,
    method,
    Object.getOwnPropertyDescriptor(EveryKeyedCommand.prototype, method)!,
  );
}

@Controller('api/other')
class OtherRoutes {
  @Post('secret')
  @NeedsConsoleKey()
  secret(): { done: true } {
    served('secret');
    return { done: true };
  }
}

describe('ConsoleKeyGuard', () => {
  let app: INestApplication;
  let log: SecurityLog;
  let records: ApprovalRecord[];

  beforeEach(async () => {
    served.mockClear();
    records = [];
    log = mock<SecurityLog>({ approval: (record: ApprovalRecord) => records.push(record) });
    const origins = new ConsoleOrigins();
    origins.listen({ host: '127.0.0.1', port: 4517 }, false);
    app = await communicationTestingApp({
      fromConsole: 'by-guard',
      controllers: [KeyedCommands, EveryKeyedCommand, OtherRoutes],
      providers: [
        { provide: APP_GUARD, useClass: ConsoleKeyGuard },
        { provide: ConsoleOrigins, useValue: origins },
        { provide: SecurityLog, useValue: log },
        {
          provide: ConsolePairing,
          useValue: mock<ConsolePairing>({ holds: (key: string | undefined) => key === GOOD_KEY }),
        },
      ],
    });
  });

  afterEach(async () => {
    await app.close();
  });

  const post = (path: string, headers: Record<string, string>, body: object = {}) =>
    request(app.getHttpServer())
      .post(path)
      .set({ Authorization: `Bearer ${TOKEN}`, ...headers })
      .send(body);

  const paired = { 'Cubo-Console-Key': GOOD_KEY, Origin: CONSOLE };

  describe('a command that needs the paired console', () => {
    describe('happy path', () => {
      it('lets a request through that carries a key the office holds, from the console’s origin', async () => {
        // Act
        const response = await post('/api/commands/rules.update', paired, { ruleId: 'r-1' });

        // Assert
        expect({ status: response.status, calls: served.mock.calls }).toEqual({
          status: 200,
          calls: [['rules.update']],
        });
      });

      it('lets a route marked directly through with the key', async () => {
        // Act
        const response = await post('/api/other/secret', paired);

        // Assert
        expect({ status: response.status, calls: served.mock.calls }).toEqual({
          status: 201,
          calls: [['secret']],
        });
      });
    });

    describe('error handling', () => {
      it('refuses a request with the token and no key, and never reaches the handler', async () => {
        // Act
        const response = await post('/api/commands/rules.update', {}, { ruleId: 'r-1' });

        // Assert
        expect({ status: response.status, body: response.body, calls: served.mock.calls }).toEqual({
          status: 403,
          body: { ok: false, failure: { name: 'ConsoleKeyRequiredFailure' } },
          calls: [],
        });
      });

      it('refuses a key the office does not hold', async () => {
        // Act
        const response = await post('/api/commands/rules.update', {
          'Cubo-Console-Key': 'revoked',
          Origin: CONSOLE,
        });

        // Assert
        expect({ status: response.status, calls: served.mock.calls }).toEqual({
          status: 403,
          calls: [],
        });
      });

      it('refuses a good key sent from a page of another origin', async () => {
        // Act
        const response = await post('/api/commands/rules.update', {
          'Cubo-Console-Key': GOOD_KEY,
          Origin: 'http://127.0.0.1:5173',
        });

        // Assert
        expect({ status: response.status, calls: served.mock.calls }).toEqual({
          status: 403,
          calls: [],
        });
      });

      it('refuses a good key that comes with no origin at all', async () => {
        // Act
        const response = await post('/api/commands/rules.update', {
          'Cubo-Console-Key': GOOD_KEY,
        });

        // Assert
        expect(response.status).toBe(403);
      });

      it('refuses a route marked directly when only the token comes', async () => {
        // Act
        const response = await post('/api/other/secret', {});

        // Assert
        expect({ status: response.status, calls: served.mock.calls }).toEqual({
          status: 403,
          calls: [],
        });
      });
    });

    describe('every command that always needs the key', () => {
      it('is listed, so the loop below covers the whole list', () => {
        // Assert
        expect(KEYED_NAMES.length).toBeGreaterThan(50);
      });

      it.each(KEYED_NAMES)('%s is refused with the token and no key', async (name) => {
        // Act
        const response = await post(`/api/commands/${name}`, {});

        // Assert
        expect({ status: response.status, calls: served.mock.calls }).toEqual({
          status: 403,
          calls: [],
        });
      });
    });
  });

  describe('tasks.create', () => {
    describe('happy path', () => {
      it('needs only the token at the office’s defaults', async () => {
        // Act
        const response = await post('/api/commands/tasks.create', {}, { floorId: 'f-1' });

        // Assert
        expect({ status: response.status, calls: served.mock.calls }).toEqual({
          status: 200,
          calls: [['tasks.create']],
        });
      });

      it('needs only the token for a careful run mode', async () => {
        // Act
        const response = await post('/api/commands/tasks.create', {}, { runMode: 'plan' });

        // Assert
        expect(response.status).toBe(200);
      });

      it('lets a paired console set a looser run mode', async () => {
        // Act
        const response = await post('/api/commands/tasks.create', paired, { runMode: 'yolo' });

        // Assert
        expect(response.status).toBe(200);
      });
    });

    describe('error handling', () => {
      it.each(['streamlined', 'yolo'])('refuses run mode %s without the key', async (runMode) => {
        // Act
        const response = await post('/api/commands/tasks.create', {}, { runMode });

        // Assert
        expect({ status: response.status, calls: served.mock.calls }).toEqual({
          status: 403,
          calls: [],
        });
      });

      it('refuses finishOnItsOwn without the key', async () => {
        // Act
        const response = await post('/api/commands/tasks.create', {}, { finishOnItsOwn: true });

        // Assert
        expect(response.status).toBe(403);
      });

      it('does not mind finishOnItsOwn left off', async () => {
        // Act
        const response = await post('/api/commands/tasks.create', {}, { finishOnItsOwn: false });

        // Assert
        expect(response.status).toBe(200);
      });
    });
  });

  describe('the security log', () => {
    it('records a paired request as allowed by the console session, with no key or token', async () => {
      // Act
      await post('/api/commands/rules.update', paired, { ruleId: 'r-1' });

      // Assert
      expect(records).toEqual([
        { command: 'rules.update', verdict: 'allowed', by: 'console-session' },
      ]);
    });

    it('records a token-only request as refused, with no key or token', async () => {
      // Act
      await post('/api/commands/rules.update', {}, { ruleId: 'r-1' });

      // Assert
      expect(records).toEqual([{ command: 'rules.update', verdict: 'refused', by: 'token-only' }]);
      expect(JSON.stringify(records)).not.toContain(TOKEN);
      expect(JSON.stringify(records)).not.toContain(GOOD_KEY);
    });

    it('names a route marked directly by its path', async () => {
      // Act
      await post('/api/other/secret', paired);

      // Assert
      expect(records).toEqual([
        { command: '/api/other/secret', verdict: 'allowed', by: 'console-session' },
      ]);
    });

    it('records nothing for a command that needs no key', async () => {
      // Act
      await post('/api/commands/tasks.send', {}, { taskId: 't-1', text: 'hi' });

      // Assert
      expect(records).toEqual([]);
    });
  });

  describe('#FromConsole', () => {
    it('tells a request from a paired console from one that is not', async () => {
      // Act
      const withKey = await post('/api/commands/tasks.send', paired, { taskId: 't', text: 'hi' });
      const withoutKey = await post('/api/commands/tasks.send', {}, { taskId: 't', text: 'hi' });

      // Assert
      expect({ withKey: withKey.body, withoutKey: withoutKey.body }).toEqual({
        withKey: { ok: true, value: true },
        withoutKey: { ok: true, value: false },
      });
    });
  });
});
