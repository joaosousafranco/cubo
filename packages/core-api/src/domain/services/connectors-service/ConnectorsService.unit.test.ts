import type { ConnectorOperation } from '@cubo/contract/kernel/Connectors';
import { Fail, mock, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { aTask } from '../../../../test/builders';
import { InMemoryRepository } from '../../../../test/InMemoryRepository';
import { TestModels } from '../../../../test/TestModels';
import { FixedClock, RecordingEvents, SequentialIds, TEST_NOW } from '../../../../test/TestSystem';
import type { Connector, ConnectorInput } from '../../models/Connector';
import { ConnectorCallFailure } from '../../models/ConnectorCallFailure';
import { ConnectorNotFoundFailure } from '../../models/ConnectorNotFoundFailure';
import { InvalidConnectorFailure } from '../../models/InvalidConnectorFailure';
import type { ReviewInput } from '../../models/ReviewInput';
import { StorageFailure } from '../../models/StorageFailure';
import type { CutText, PermissionRequest } from '../../models/Task';
import type { ConnectorCall } from '../../ports/ConnectorClients';
import type { DeskDecision, PermissionDesk } from '../permission-desk/PermissionDesk';
import type { TaskJournal } from '../task-journal/TaskJournal';
import { type ConnectorSecret, ConnectorsService, MAX_ANSWER_CHARS } from './ConnectorsService';

const models = new TestModels();

const READ: ConnectorOperation = { name: 'list_issues', description: 'Lists issues', write: false };
const WRITE: ConnectorOperation = {
  name: 'create_issue',
  description: 'Creates an issue',
  write: true,
};
const API: ConnectorInput = {
  name: 'Tracker',
  kind: 'openapi',
  address: 'https://tracker.example.com/openapi.json',
  signIn: { kind: 'bearer' },
  writes: 'off',
};
const SAVED: Connector = {
  id: 'c-1',
  ...API,
  operations: [READ, WRITE],
  createdAt: TEST_NOW,
};

type Options = {
  readonly connectors?: Connector[];
  readonly secrets?: ConnectorSecret[];
  readonly operations?: Result<readonly ConnectorOperation[], ConnectorCallFailure>;
  readonly answer?: Result<string, ConnectorCallFailure>;
  readonly decision?: DeskDecision;
};

function service(options: Options = {}) {
  const connectors = new InMemoryRepository<Connector>(options.connectors ?? [SAVED]);
  const secrets = new InMemoryRepository<ConnectorSecret>(options.secrets ?? []);
  const events = new RecordingEvents();
  const looked: (string | undefined)[] = [];
  const calls: { connector: string; call: ConnectorCall; secret: string | undefined }[] = [];
  const asked: string[] = [];
  const requests: (Omit<PermissionRequest, 'requestedAt'> & CutText)[] = [];
  const reviewInputs: (ReviewInput | undefined)[] = [];
  const connectorsService = new ConnectorsService(
    connectors,
    secrets,
    {
      operations: async (_connector, secret) => {
        looked.push(secret);
        return options.operations ?? Ok([WRITE, READ]);
      },
      call: async (connector, call, secret) => {
        calls.push({ connector: connector.name, call, secret });
        return options.answer ?? Ok('[{"id":1}]');
      },
    },
    mock<PermissionDesk>({
      ask: async (
        taskId: string,
        request: Omit<PermissionRequest, 'requestedAt'> & CutText,
        reviewInput?: ReviewInput,
      ) => {
        reviewInputs.push(reviewInput);
        asked.push(`${taskId} ${request.title} ${request.detail}`);
        requests.push(request);
        return options.decision ?? { outcome: 'selected', optionId: 'allow' };
      },
    }),
    mock<TaskJournal>({
      get: (taskId: string) =>
        taskId === 'task-1' ? aTask({ agentTypeId: 'software-engineer' }) : undefined,
    }),
    events,
    new SequentialIds(),
    new FixedClock(),
    models.connectorRules,
  );
  const found = { connectorsService, connectors, secrets, events, looked, calls, asked, requests };
  return { ...found, reviewInputs };
}

describe('ConnectorsService', () => {
  describe('adding and changing connections', () => {
    it('adds a connection with its sign-in, looks up what it can do, reading first, and lists it signed in', async () => {
      // Arrange
      const { connectorsService, secrets, looked } = service({ connectors: [] });

      // Act
      const [added] = await connectorsService.add(API, '  token-1  ');
      const [listed] = await connectorsService.list();

      // Assert
      expect({ added, secrets: secrets.all(), looked, listed }).toEqual({
        added: { ...SAVED, id: 'conn-1' },
        secrets: [{ id: 'conn-1', value: 'token-1', marker: expect.any(String) }],
        looked: ['token-1'],
        listed: [{ ...SAVED, id: 'conn-1', signedIn: true }],
      });
    });

    it('keeps why it could not look, adds without a sign-in, and refuses a taken name, too many or an invalid one', async () => {
      // Arrange
      const { connectorsService, secrets } = service({
        operations: Fail(new ConnectorCallFailure('unreachable')),
      });
      const full = service({
        connectors: Array.from({ length: 50 }, (_, index) => ({
          ...SAVED,
          id: `c-${index}`,
          name: `C ${index}`,
        })),
      });

      // Act
      const [other] = await connectorsService.add({ ...API, name: 'Other' }, '  ');
      const [, takenName] = await connectorsService.add({ ...API, name: 'tracker' });
      const [, invalid] = await connectorsService.add({ ...API, name: '' });
      const [, tooMany] = await full.connectorsService.add(API);

      // Assert
      expect({
        problem: other?.problem,
        secrets: secrets.all(),
        takenName,
        invalid: invalid?.constructor.name,
        tooMany,
      }).toEqual({
        problem: 'unreachable',
        secrets: [],
        takenName: new InvalidConnectorFailure('A connection is already called "tracker".'),
        invalid: 'InvalidConnectorFailure',
        tooMany: new InvalidConnectorFailure('The office keeps at most 50 connections.'),
      });
    });

    it('changes what the user says, looking again once it moved, and refuses a taken name', async () => {
      // Arrange
      const { connectorsService, looked } = service({
        connectors: [SAVED, { ...SAVED, id: 'c-2', name: 'Docs' }],
      });

      // Act
      const [asked] = await connectorsService.update('c-1', { writes: 'ask' });
      const lookedBefore = looked.length;
      const [moved] = await connectorsService.update('c-1', {
        address: 'https://new.example.com/spec.json',
      });
      const [, takenName] = await connectorsService.update('c-1', { name: 'docs' });
      const [, invalid] = await connectorsService.update('c-1', { name: '' });
      const [, missing] = await connectorsService.update('nope', {});

      // Assert
      expect({
        writes: asked?.writes,
        lookedBefore,
        moved: moved?.operations,
        lookedAfter: looked.length,
        takenName,
        invalid: invalid?.constructor.name,
        missing,
      }).toEqual({
        writes: 'ask',
        lookedBefore: 0,
        moved: [READ, WRITE],
        lookedAfter: 1,
        takenName: new InvalidConnectorFailure('A connection is already called "docs".'),
        invalid: 'InvalidConnectorFailure',
        missing: new ConnectorNotFoundFailure('nope'),
      });
    });

    it('signs in and out, looks again, and removes a connection with its sign-in', async () => {
      // Arrange
      const { connectorsService, secrets, connectors, looked, events } = service();

      // Act
      await connectorsService.signIn('c-1', ' new ');
      const signedIn = secrets.all();
      await connectorsService.signIn('c-1', null);
      const signedOut = secrets.all();
      await connectorsService.refresh('c-1');
      const [, removed] = await connectorsService.remove('c-1');

      // Assert
      expect({
        signedIn,
        signedOut,
        looked,
        removed,
        left: connectors.all(),
        changed: events.ofType('office.changed').length,
      }).toEqual({
        signedIn: [{ id: 'c-1', value: 'new', marker: expect.any(String) }],
        signedOut: [],
        looked: ['new', undefined, undefined],
        removed: undefined,
        left: [],
        changed: 4,
      });
    });

    it('fails for a connection that is not there', async () => {
      // Arrange
      const { connectorsService } = service();

      // Act
      const failures = [
        (await connectorsService.signIn('nope', 'x'))[1],
        (await connectorsService.refresh('nope'))[1],
        (await connectorsService.remove('nope'))[1],
      ];

      // Assert
      expect(failures).toEqual([1, 2, 3].map(() => new ConnectorNotFoundFailure('nope')));
    });

    it('fails when its records cannot be read or kept', async () => {
      // Arrange
      const disk = new StorageFailure('disk');
      const listing = service();
      listing.connectors.failOn('list', disk);
      const secretsList = service();
      secretsList.secrets.failOn('list', disk);
      const getting = service();
      getting.connectors.failOn('get', disk);
      const saving = service({ connectors: [] });
      saving.secrets.failOn('save', disk);
      const signing = service();
      signing.secrets.failOn('save', disk);
      const reading = service();
      reading.secrets.failOn('get', disk);
      const removingSecret = service();
      removingSecret.secrets.failOn('remove', disk);
      const removing = service();
      removing.connectors.failOn('remove', disk);
      const storing = service();
      storing.connectors.failOn('save', disk);
      const updating = service();
      const list = updating.connectors.list.bind(updating.connectors);
      let lists = 0;
      updating.connectors.list = async () => {
        lists += 1;
        return lists === 1 ? Fail(disk) : list();
      };

      // Act
      const failures = [
        (await listing.connectorsService.list())[1],
        (await secretsList.connectorsService.list())[1],
        (await listing.connectorsService.add(API))[1],
        (await getting.connectorsService.update('c-1', {}))[1],
        (await updating.connectorsService.update('c-1', {}))[1],
        (await saving.connectorsService.add(API, 'token'))[1],
        (await signing.connectorsService.signIn('c-1', 'token'))[1],
        (await reading.connectorsService.refresh('c-1'))[1],
        (await removingSecret.connectorsService.signIn('c-1', '  '))[1],
        (await removingSecret.connectorsService.remove('c-1'))[1],
        (await removing.connectorsService.remove('c-1'))[1],
        (await storing.connectorsService.refresh('c-1'))[1],
        (await listing.connectorsService.usable('task-1'))[1],
      ];

      // Assert
      expect(failures).toEqual(failures.map(() => disk));
    });

    describe('happy path', () => {
      it.each([
        ['address', { address: 'https://new.example.com/spec.json' }],
        ['kind', { kind: 'graphql' as const }],
        ['sign-in method', { signIn: { kind: 'header' as const, header: 'X-Key' } }],
      ])(
        'moves a connection whose %s changes signed out: it looks again without the kept sign-in and forgets it',
        async (_, changes) => {
          // Arrange
          const { connectorsService, secrets, looked } = service({
            secrets: [{ id: 'c-1', value: 'old' }],
          });

          // Act
          const [moved] = await connectorsService.update('c-1', changes);
          const [listed] = await connectorsService.list();

          // Assert
          expect({
            moved: moved && { ...moved, ...changes },
            looked,
            secrets: secrets.all(),
            signedIn: listed?.map((one) => one.signedIn),
          }).toEqual({
            moved,
            looked: [undefined],
            secrets: [],
            signedIn: [false],
          });
        },
      );

      it.each([
        ['name', { name: 'Tickets' }],
        ['agent types', { agentTypeIds: ['qa'] }],
        ['writes', { writes: 'ask' as const }],
        ['address only in its spaces', { address: ` ${SAVED.address} ` }],
      ])('keeps the sign-in of a connection whose %s changes', async (_, changes) => {
        // Arrange
        const { connectorsService, secrets } = service({
          secrets: [{ id: 'c-1', value: 'old' }],
        });

        // Act
        const [changed] = await connectorsService.update('c-1', changes);
        const [listed] = await connectorsService.list();

        // Assert
        expect({
          changed: changed !== undefined,
          secrets: secrets.all(),
          signedIn: listed?.map((one) => one.signedIn),
        }).toEqual({
          changed: true,
          secrets: [{ id: 'c-1', value: 'old' }],
          signedIn: [true],
        });
      });

      it('looks again, with the kept sign-in, at a connection that could do nothing yet when only its name changes', async () => {
        // Arrange
        const { connectorsService, looked } = service({
          connectors: [{ ...SAVED, operations: [] }],
          secrets: [{ id: 'c-1', value: 'old' }],
        });

        // Act
        const [renamed] = await connectorsService.update('c-1', { name: 'Tickets' });

        // Assert
        expect({ operations: renamed?.operations, looked }).toEqual({
          operations: [READ, WRITE],
          looked: ['old'],
        });
      });
    });

    describe('error handling', () => {
      it('keeps the connection and its sign-in when a move is refused before it is stored', async () => {
        // Arrange
        const { connectorsService, secrets, connectors } = service({
          connectors: [SAVED, { ...SAVED, id: 'c-2', name: 'Docs' }],
          secrets: [{ id: 'c-1', value: 'old' }],
        });
        const reading = service({ secrets: [{ id: 'c-1', value: 'old' }] });
        reading.secrets.failOn('get', new StorageFailure('disk'));

        // Act
        const [, taken] = await connectorsService.update('c-1', {
          name: 'docs',
          address: 'https://new.example.com/spec.json',
        });
        const [, invalid] = await connectorsService.update('c-1', { kind: 'graphql', address: '' });
        const [, unread] = await reading.connectorsService.update('c-1', {
          address: 'https://new.example.com/spec.json',
        });

        // Assert
        expect({
          taken,
          invalid: invalid?.constructor.name,
          unread,
          secrets: [...secrets.all(), ...reading.secrets.all()],
          address: connectors.find('c-1')?.address,
        }).toEqual({
          taken: new InvalidConnectorFailure('A connection is already called "docs".'),
          invalid: 'InvalidConnectorFailure',
          unread: new StorageFailure('disk'),
          secrets: [
            { id: 'c-1', value: 'old' },
            { id: 'c-1', value: 'old' },
          ],
          address: SAVED.address,
        });
      });

      it('keeps the old sign-in when a moved connection cannot be stored, or nothing when there was none', async () => {
        // Arrange
        const signedIn = service({ secrets: [{ id: 'c-1', value: 'old' }] });
        signedIn.connectors.failOn('save', new StorageFailure('disk'));
        const signedOut = service();
        signedOut.connectors.failOn('save', new StorageFailure('disk'));
        const move = { address: 'https://new.example.com/spec.json' };

        // Act
        const [, failure] = await signedIn.connectorsService.update('c-1', move);
        const [, noSecret] = await signedOut.connectorsService.update('c-1', move);

        // Assert
        expect({
          failure,
          noSecret,
          secrets: signedIn.secrets.all(),
          none: signedOut.secrets.all(),
          address: signedIn.connectors.find('c-1')?.address,
        }).toEqual({
          failure: new StorageFailure('disk'),
          noSecret: new StorageFailure('disk'),
          secrets: [{ id: 'c-1', value: 'old' }],
          none: [],
          address: SAVED.address,
        });
      });

      it('stores a new connection before its sign-in, and keeps neither when one of them cannot be kept', async () => {
        // Arrange
        const storing = service({ connectors: [] });
        storing.connectors.failOn('save', new StorageFailure('disk'));
        const signing = service({ connectors: [] });
        signing.secrets.failOn('save', new StorageFailure('disk'));

        // Act
        const [, notStored] = await storing.connectorsService.add(API, 'token');
        const [, notSigned] = await signing.connectorsService.add(API, 'token');

        // Assert
        expect({
          notStored,
          notSigned,
          secrets: storing.secrets.all(),
          connectors: signing.connectors.all(),
        }).toEqual({
          notStored: new StorageFailure('disk'),
          notSigned: new StorageFailure('disk'),
          secrets: [],
          connectors: [],
        });
      });

      it('keeps neither a new connection nor its sign-in when what it can do cannot be stored, so a retry is not refused', async () => {
        // Arrange
        const storing = service({ connectors: [] });
        const keepSecret = storing.secrets.save.bind(storing.secrets);
        vi.spyOn(storing.secrets, 'save').mockImplementation(async (secret) => {
          const kept = await keepSecret(secret);
          storing.connectors.failOn('save', new StorageFailure('disk'));
          return kept;
        });
        const reading = service({ connectors: [] });
        reading.secrets.failOn('get', new StorageFailure('unreadable'));

        // Act
        const [, notDescribed] = await storing.connectorsService.add(API, 'token');
        const [, notRead] = await reading.connectorsService.add(API);

        // Assert
        expect({
          notDescribed,
          notRead,
          stored: storing.connectors.all(),
          signIns: storing.secrets.all(),
          read: reading.connectors.all(),
        }).toEqual({
          notDescribed: new StorageFailure('disk'),
          notRead: new StorageFailure('unreadable'),
          stored: [],
          signIns: [],
          read: [],
        });
      });
    });
  });

  describe('calls', () => {
    it('lists the connections a task’s person may use, and none for a task that is gone', async () => {
      // Arrange
      const { connectorsService } = service({
        connectors: [
          SAVED,
          { ...SAVED, id: 'c-2', name: 'Testers only', agentTypeIds: ['tester'] },
        ],
      });

      // Act
      const [usable] = await connectorsService.usable('task-1');
      const [gone] = await connectorsService.usable('task-9');

      // Assert
      expect({ usable: usable?.map((each) => each.name), gone }).toEqual({
        usable: ['Tracker'],
        gone: [],
      });
    });

    it('calls a reading operation signed in, notes when it was used, and cuts a long answer', async () => {
      // Arrange
      const { connectorsService, calls, connectors } = service({
        secrets: [{ id: 'c-1', value: 'token-1' }],
        answer: Ok('x'.repeat(MAX_ANSWER_CHARS + 5)),
      });

      // Act
      const [answer] = await connectorsService.call('task-1', ' tracker ', 'list_issues', {
        state: 'open',
      });

      // Assert
      expect({
        cut: answer?.endsWith(`\n[cut at ${MAX_ANSWER_CHARS} characters]`),
        length: answer?.length,
        calls,
        used: connectors.find('c-1')?.lastUsedAt,
      }).toEqual({
        cut: true,
        length: MAX_ANSWER_CHARS + 26,
        calls: [
          {
            connector: 'Tracker',
            call: { operation: 'list_issues', input: { state: 'open' } },
            secret: 'token-1',
          },
        ],
        used: TEST_NOW,
      });
    });

    it('refuses an unknown connection or operation, and a write while writes are off', async () => {
      // Arrange
      const { connectorsService, calls } = service();

      // Act
      const failures = [
        (await connectorsService.call('task-1', 'Nowhere', 'list_issues', {}))[1],
        (await connectorsService.call('task-1', 'Tracker', 'drop_all', {}))[1],
        (await connectorsService.call('task-1', 'Tracker', 'create_issue', {}))[1],
      ];

      // Assert
      expect({ failures, calls }).toEqual({
        failures: [
          new ConnectorCallFailure('There is no connection called "Nowhere" that you may use.'),
          new ConnectorCallFailure(
            '"Tracker" has no operation "drop_all"; list the connections to see what it can do.',
          ),
          new ConnectorCallFailure(
            '"Tracker" may only read: "create_issue" changes something, and its writes are off.',
          ),
        ],
        calls: [],
      });
    });

    it('marks the permission request of a write as acting outside the office', async () => {
      // Arrange
      const asking = { ...SAVED, writes: 'ask' as const };
      const { connectorsService, requests } = service({ connectors: [asking] });

      // Act
      await connectorsService.call('task-1', 'Tracker', 'create_issue', { title: 'Bug' });

      // Assert
      expect(requests.map((r) => r.actionKind)).toEqual(['outside']);
    });

    it('gives the rule reviewer the whole input of a write, which the card cuts', async () => {
      // Arrange
      const asking = { ...SAVED, writes: 'ask' as const };
      const { connectorsService, requests, reviewInputs } = service({ connectors: [asking] });
      const input = { title: 'b'.repeat(5_000) };

      // Act
      await connectorsService.call('task-1', 'Tracker', 'create_issue', input);

      // Assert
      expect(reviewInputs).toEqual([
        {
          title: 'Tracker: create_issue',
          input: {
            connection: 'Tracker',
            connectionId: 'c-1',
            kind: API.kind,
            address: API.address,
            signIn: SAVED.signIn,
            operation: 'create_issue',
            arguments: input,
          },
        },
      ]);
      expect(requests.map((request) => request.detail?.length)).toEqual([2_000]);
    });

    it('marks a write with how it signs in and a sign that changes with the secret, never the secret', async () => {
      // Arrange
      const asking = { ...SAVED, writes: 'ask' as const };
      const { connectorsService, reviewInputs } = service({ connectors: [asking] });
      const marks: unknown[] = [];

      // Act
      for (const secret of ['token-1', 'token-2']) {
        await connectorsService.signIn('c-1', secret);
        await connectorsService.call('task-1', 'Tracker', 'create_issue', {});
        marks.push(reviewInputs.at(-1)?.input);
      }

      // Assert
      const signed = expect.objectContaining({
        signIn: SAVED.signIn,
        signInMarker: expect.stringMatching(/^conn-/),
      });
      expect(marks).toEqual([signed, signed]);
      expect(marks[1]).not.toEqual(marks[0]);
      expect(JSON.stringify(marks)).not.toContain('token-');
    });

    it('does not call a write whose sign-in the office cannot read', async () => {
      // Arrange
      const asking = { ...SAVED, writes: 'ask' as const };
      const { connectorsService, secrets, asked, calls } = service({ connectors: [asking] });
      secrets.failOn('get', new StorageFailure(new Error('disk')));

      // Act
      const [, failure] = await connectorsService.call('task-1', 'Tracker', 'create_issue', {});

      // Assert
      expect(failure).toEqual(
        new ConnectorCallFailure('The office could not read the sign-in of "Tracker".'),
      );
      expect({ asked, calls }).toEqual({ asked: [], calls: [] });
    });

    it('neither asks nor marks a request for a read, even when writes ask', async () => {
      // Arrange
      const asking = { ...SAVED, writes: 'ask' as const };
      const { connectorsService, requests, asked } = service({ connectors: [asking] });

      // Act
      await connectorsService.call('task-1', 'Tracker', 'list_issues', {});

      // Assert
      expect({ requests, asked }).toEqual({ requests: [], asked: [] });
    });

    it('asks before a write when writes ask, and calls it only once allowed', async () => {
      // Arrange
      const asking = { ...SAVED, writes: 'ask' as const };
      const allowed = service({ connectors: [asking] });
      const rejected = service({
        connectors: [asking],
        decision: { outcome: 'selected', optionId: 'reject' },
      });
      const cancelled = service({ connectors: [asking], decision: { outcome: 'cancelled' } });

      // Act
      const [answer] = await allowed.connectorsService.call('task-1', 'Tracker', 'create_issue', {
        title: 'Bug',
      });
      const [, refused] = await rejected.connectorsService.call(
        'task-1',
        'Tracker',
        'create_issue',
        {},
      );
      const [, gone] = await cancelled.connectorsService.call(
        'task-1',
        'Tracker',
        'create_issue',
        {},
      );

      // Assert
      expect({
        answer,
        asked: allowed.asked,
        refused,
        gone,
        calls: [rejected.calls.length, cancelled.calls.length],
      }).toEqual({
        answer: '[{"id":1}]',
        asked: ['task-1 Tracker: create_issue {"title":"Bug"}'],
        refused: new ConnectorCallFailure('The user did not allow "create_issue" on "Tracker".'),
        gone: new ConnectorCallFailure('The user did not allow "create_issue" on "Tracker".'),
        calls: [0, 0],
      });
    });

    it('says why nobody was asked, when that is why nothing was called', async () => {
      // Arrange
      const { connectorsService, calls } = service({
        connectors: [{ ...SAVED, writes: 'ask' as const }],
        decision: { outcome: 'cancelled', unasked: 'Too many already wait.' },
      });

      // Act
      const [, refused] = await connectorsService.call('task-1', 'Tracker', 'create_issue', {});

      // Assert
      expect({ refused, calls }).toEqual({
        refused: new ConnectorCallFailure('Too many already wait.'),
        calls: [],
      });
    });

    it('says why a call failed, and fails when the sign-in or the record cannot be read or kept', async () => {
      // Arrange
      const disk = new StorageFailure('disk');
      const failing = service({ answer: Fail(new ConnectorCallFailure('401 Unauthorized')) });
      const secret = service();
      secret.secrets.failOn('get', disk);
      const record = service();
      record.connectors.failOn('save', disk);
      const listing = service();
      listing.connectors.failOn('list', disk);

      // Act
      const failures = [
        (await failing.connectorsService.call('task-1', 'Tracker', 'list_issues', {}))[1],
        (await secret.connectorsService.call('task-1', 'Tracker', 'list_issues', {}))[1],
        (await record.connectorsService.call('task-1', 'Tracker', 'list_issues', {}))[1],
        (await listing.connectorsService.call('task-1', 'Tracker', 'list_issues', {}))[1],
      ];

      // Assert
      expect(failures).toEqual([new ConnectorCallFailure('401 Unauthorized'), disk, disk, disk]);
    });
  });
});

describe('ConnectorsService, the card of a change', () => {
  const written = (text: string) => JSON.stringify({ text });
  const around = written('').length;

  it.each<[string, number, number | undefined]>([
    ['says nothing was left off input that fits', 2_000 - around, undefined],
    ['says how much of longer input was left off', 2_000 - around + 7, 7],
  ])('%s', async (_case, length, detailCut) => {
    // Arrange
    const { connectorsService, requests } = service({
      connectors: [{ ...SAVED, writes: 'ask' }],
    });
    const text = 'x'.repeat(length);

    // Act
    await connectorsService.call('task-1', 'tracker', 'create_issue', { text });

    // Assert
    expect(
      requests.map((request) => [request.detail, request.detailCut, request.wholeDetail]),
    ).toEqual([[written(text).slice(0, 2_000), detailCut, detailCut ? written(text) : undefined]]);
  });
});
