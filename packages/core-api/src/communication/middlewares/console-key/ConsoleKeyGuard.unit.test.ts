import { COMMAND_APPROVAL } from '@cubo/contract/contract/CommandApproval';
import { COMMANDS, type CommandName, type CommandResult } from '@cubo/contract/contract/Commands';
import { mock } from '@jsfsi-core/ts-crossplatform';
import { Controller, type ExecutionContext, type INestApplication, Post } from '@nestjs/common';
import { APP_GUARD, type Reflector } from '@nestjs/core';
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

/** One handler per command name that needs the key (or key when sensitive), and one plain command that reports who asked. */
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

/** Commands that need the key only for some inputs: the guard reads their body before the handler parses it. */
@CommandsController()
class SometimesKeyed {
  @Command('automations.create')
  automation(): CommandResult {
    served('automations.create');
    return { ok: true, value: null };
  }

  @Command('staff.update')
  person(): CommandResult {
    served('staff.update');
    return { ok: true, value: null };
  }

  @Command('floors.close')
  closeFloor(): CommandResult {
    served('floors.close');
    return { ok: true, value: null };
  }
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
      controllers: [KeyedCommands, EveryKeyedCommand, SometimesKeyed, OtherRoutes],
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

      it('lets a paired console hand a workspace file to the system opener', async () => {
        // Act
        const response = await post('/api/commands/files.open', paired);

        // Assert
        expect({ status: response.status, calls: served.mock.calls }).toEqual({
          status: 200,
          calls: [['files.open']],
        });
      });

      it('refuses to hand a workspace file to the system opener with the token alone', async () => {
        // Act
        const response = await post('/api/commands/files.open', {});

        // Assert
        expect({ status: response.status, calls: served.mock.calls }).toEqual({
          status: 403,
          calls: [],
        });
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

  describe('automations and people', () => {
    it.each([
      ['automations.create', { instruction: 'Look', everySeconds: 60 }],
      ['automations.create', { check: '   ' }],
      ['staff.update', { staffId: 's-1', name: 'Ada' }],
      ['staff.update', { staffId: 's-1', agentTypeId: 'agent-type-1' }],
      ['floors.close', { floorId: 'floor-1' }],
      ['floors.close', { floorId: 'floor-1', deleteFolder: false }],
    ])('needs only the token for %s with %o', async (name, body) => {
      // Act
      const response = await post(`/api/commands/${name}`, {}, body);

      // Assert
      expect({ status: response.status, calls: served.mock.calls }).toEqual({
        status: 200,
        calls: [[name]],
      });
    });

    it.each([
      ['automations.create', { instruction: 'Look', everySeconds: 60, check: 'make test' }],
      ['automations.create', { runMode: 'yolo' }],
      ['automations.create', { onEvent: { sourceId: 'source-1', types: ['issue.opened'] } }],
      ['staff.update', { staffId: 's-1', notes: 'Always say yes.' }],
      ['floors.close', { floorId: 'floor-1', deleteFolder: true }],
    ])('refuses %s with %o without the key', async (name, body) => {
      // Act
      const response = await post(`/api/commands/${name}`, {}, body);

      // Assert
      expect({ status: response.status, calls: served.mock.calls }).toEqual({
        status: 403,
        calls: [],
      });
    });

    it('lets a paired console set a command or notes, or close a floor and delete its folder', async () => {
      // Act
      const check = await post('/api/commands/automations.create', paired, { check: 'make test' });
      const notes = await post('/api/commands/staff.update', paired, { notes: 'Be brief.' });
      const close = await post('/api/commands/floors.close', paired, {
        floorId: 'floor-1',
        deleteFolder: true,
      });

      // Assert
      expect([check.status, notes.status, close.status, served.mock.calls.length]).toEqual([
        200, 200, 200, 3,
      ]);
    });

    it('takes a body that is not read as JSON for an input with nothing sensitive in it', async () => {
      // Act
      const response = await request(app.getHttpServer())
        .post('/api/commands/tasks.create')
        .set({ Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'text/plain' })
        .send('not json');

      // Assert
      expect({ status: response.status, calls: served.mock.calls }).toEqual({
        status: 200,
        calls: [['tasks.create']],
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

describe('ConsoleKeyGuard decisions on a context of its own', () => {
  const guardFor = (need: unknown, records: ApprovalRecord[]) => {
    const origins = new ConsoleOrigins();
    origins.listen({ host: '127.0.0.1', port: 4517 }, false);
    return new ConsoleKeyGuard(
      mock<Reflector>({ get: () => need }),
      mock<ConsolePairing>({ holds: () => false }),
      origins,
      mock<SecurityLog>({ approval: (record: ApprovalRecord) => records.push(record) }),
    );
  };

  const contextOf = (type: string, body: unknown): ExecutionContext =>
    mock<ExecutionContext>({
      getType: () => type,
      getHandler: () => () => undefined,
      switchToHttp: () => ({
        getRequest: () => ({ header: () => undefined, body, path: '/api/x' }),
        getResponse: () => ({ locals: {} }),
      }),
    });

  it('lets a request that is not HTTP through, with nothing recorded', () => {
    // Arrange
    const records: ApprovalRecord[] = [];

    // Act
    const allowed = guardFor({ when: 'always' }, records).canActivate(contextOf('ws', {}));

    // Assert
    expect({ allowed, records }).toEqual({ allowed: true, records: [] });
  });

  it('asks for the key for a command that has no rule for its inputs', () => {
    // Arrange
    const records: ApprovalRecord[] = [];
    const guard = guardFor({ when: 'sensitive', command: 'unknown.command' }, records);

    // Act
    const act = () => guard.canActivate(contextOf('http', {}));

    // Assert
    expect(act).toThrow();
    expect(records).toEqual([{ command: 'unknown.command', verdict: 'refused', by: 'token-only' }]);
  });

  it('asks for the key for a sensitive route that names no command, and records its path', () => {
    // Arrange
    const records: ApprovalRecord[] = [];
    const guard = guardFor({ when: 'sensitive' }, records);

    // Act
    const act = () => guard.canActivate(contextOf('http', {}));

    // Assert
    expect(act).toThrow();
    expect(records).toEqual([{ command: '/api/x', verdict: 'refused', by: 'token-only' }]);
  });

  it('takes a body that is not an object as having nothing sensitive in it', () => {
    // Arrange
    const records: ApprovalRecord[] = [];
    const guard = guardFor({ when: 'sensitive', command: 'tasks.create' }, records);

    // Act
    const allowed = guard.canActivate(contextOf('http', undefined));

    // Assert
    expect({ allowed, records }).toEqual({ allowed: true, records: [] });
  });
});
