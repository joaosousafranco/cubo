import { AppInput } from '@cubo/contract/kernel/AppInput';
import { aFloor, anApp, aSnapshot, aStateMark } from '../../../test/fixtures';
import { Apps } from './Apps';

const apps = new Apps(new AppInput());

describe('Apps', () => {
  it('reads what an inspect, a page and a page’s request answer', () => {
    // Arrange
    const {
      id: _id,
      floorId: _floor,
      folder: _folder,
      grants: _grants,
      runs: _runs,
      running: _running,
      installedAt: _i,
      updatedAt: _u,
      ...preview
    } = anApp();

    // Act
    const read = [
      apps.readAppPreview(preview),
      apps.readAppPreview({ name: 1 }),
      apps.readPage('<p>hi</p>'),
      apps.readPage(null),
      apps.readRunRequest({ type: 'cubo:run', command: 'refresh' }),
      apps.readRunRequest({ type: 'other', command: 'refresh' }),
      apps.readRunRequest({ type: 'cubo:run', command: 'start', input: 'card-7; rm -rf ~' }),
      apps.readRunRequest({ type: 'cubo:run', command: 'start', input: 'x'.repeat(201) }),
      apps.readRunRequest({ type: 'cubo:run', command: 'start', input: 'card\u00007' }),
      apps.readRunRequest({ type: 'cubo:run', command: 'start', input: 7 }),
      apps.readAppPreview({
        ...preview,
        commands: [{ name: 'start', title: 'Start', run: 'node b.mjs', state: false, lead: true }],
      })?.commands,
    ];

    // Assert
    expect(read).toEqual([
      preview,
      undefined,
      '<p>hi</p>',
      undefined,
      { command: 'refresh' },
      undefined,
      { command: 'start', input: 'card-7; rm -rf ~' },
      { command: 'start', refused: 'tooLong' },
      { command: 'start', refused: 'control' },
      undefined,
      [{ name: 'start', title: 'Start', run: 'node b.mjs', state: false, lead: true }],
    ]);
  });

  it('starts the install from the page, the lead and every command, and finds a floor’s apps and last runs', () => {
    // Arrange
    const run = (command: string, at: string) => ({
      command,
      at,
      by: 'you' as const,
      ok: true,
      output: '',
    });
    const app = anApp({ runs: [run('refresh', 'a'), run('publish', 'b'), run('refresh', 'c')] });
    const snapshot = aSnapshot({ apps: [app, anApp({ id: 'app-2', floorId: 'floor-2' })] });

    // Act
    const found = {
      grants: apps.defaultGrants(app),
      on: apps.appsOn(snapshot, 'floor-1').map((each) => each.id),
      last: apps.lastRun(app, 'refresh')?.at,
      none: apps.lastRun(app, 'lint'),
    };

    // Assert
    expect(found).toEqual({
      grants: {
        page: true,
        lead: true,
        tools: false,
        automations: false,
        commands: ['refresh', 'publish'],
      },
      on: ['app-1'],
      last: 'c',
      none: undefined,
    });
  });

  it('lists the app commands an automation may run first, or every one to name what an automation runs', () => {
    // Arrange
    const snapshot = aSnapshot({
      apps: [
        anApp({ grants: { ...anApp().grants, automations: true } }),
        anApp({ id: 'app-2', title: 'Board' }),
        anApp({
          id: 'app-3',
          floorId: 'floor-2',
          grants: { ...anApp().grants, automations: true },
        }),
      ],
    });

    // Act
    const steps = [
      apps.appSteps(snapshot, 'floor-1'),
      apps.appSteps(snapshot, 'floor-1', true).map((step) => step.key),
    ];

    // Assert
    expect(steps).toEqual([
      [{ key: 'app-1/refresh', label: 'Release notes: Refresh' }],
      ['app-1/refresh', 'app-1/publish', 'app-2/refresh', 'app-2/publish'],
    ]);
  });

  it('puts a global app on every floor, with its state on each, and uses it on the floor the user is on', () => {
    // Arrange
    const global = anApp({
      id: 'app-g',
      floorId: 'floor-2',
      global: true,
      stateMark: aStateMark('web'),
      stateMarks: { 'floor-1': aStateMark('orders') },
    });
    const snapshot = aSnapshot({
      apps: [anApp(), global, anApp({ id: 'app-3', floorId: 'floor-2' })],
    });

    // Act
    const found = {
      on: apps.appsOn(snapshot, 'floor-1').map((each) => [each.id, each.stateMark?.line]),
      nowhere: apps.onFloor(global, 'floor-3').stateMark,
      available: [apps.availableOn(global, 'floor-9'), apps.availableOn(anApp(), 'floor-9')],
      floor: [
        apps.floorFor(global, 'floor-1'),
        apps.floorFor(anApp(), 'floor-2'),
        apps.floorFor(anApp(), undefined),
      ],
    };

    // Assert
    expect(found).toEqual({
      on: [
        ['app-1', undefined],
        ['app-g', 'orders'],
      ],
      nowhere: undefined,
      available: [true, false],
      floor: ['floor-1', 'floor-1', 'floor-1'],
    });
  });

  it('offers to copy an app to every other floor without an app of its name', () => {
    // Arrange
    const floors = [
      aFloor(),
      aFloor({ id: 'floor-2' }),
      aFloor({ id: 'floor-3' }),
      aFloor({ id: 'floor-4' }),
    ];
    const snapshot = aSnapshot({
      floors,
      apps: [
        anApp(),
        anApp({ id: 'app-2', floorId: 'floor-2' }),
        anApp({ id: 'app-3', floorId: 'floor-3', name: 'board', global: true }),
      ],
    });

    // Act
    const targets = apps.copyTargets(snapshot, anApp()).map((floor) => floor.id);

    // Assert
    expect(targets).toEqual(['floor-3', 'floor-4']);
  });

  it('offers a floor the apps of other floors it has no app of the name of, never a global one', () => {
    // Arrange
    const floors = [
      aFloor({ id: 'a', name: 'A' }),
      aFloor({ id: 'b', name: 'B' }),
      aFloor({ id: 'c', name: 'C' }),
      aFloor({ id: 'd', name: 'D' }),
    ];
    const snapshot = aSnapshot({
      floors,
      apps: [
        anApp({ id: 'board-a', floorId: 'a', name: 'pr-board' }),
        anApp({ id: 'board-c', floorId: 'c', name: 'pr-board' }),
        anApp({ id: 'notes-b', floorId: 'b', name: 'notes' }),
        anApp({ id: 'notes-c', floorId: 'c', name: 'notes' }),
        anApp({ id: 'global', floorId: 'c', name: 'everywhere', global: true }),
        anApp({ id: 'lost', floorId: 'gone', name: 'lost' }),
      ],
    });

    // Act
    const offered = (floorId: string) =>
      apps.copyableTo(snapshot, floorId).map((entry) => `${entry.app.id}@${entry.floor.name}`);

    // Assert
    expect({ b: offered('b'), d: offered('d') }).toEqual({
      b: ['board-a@A', 'board-c@C'],
      d: ['board-a@A', 'board-c@C', 'notes-b@B', 'notes-c@C'],
    });
  });

  it('gives the apps hung on a floor’s wall, as they are on it, and only while they are on the floor', () => {
    // Arrange
    const snapshot = aSnapshot({
      apps: [
        anApp({ id: 'own', wallFloors: ['floor-1'] }),
        anApp({ id: 'down' }),
        anApp({ id: 'other', floorId: 'floor-2', wallFloors: ['floor-1'] }),
        anApp({
          id: 'global',
          floorId: 'floor-2',
          global: true,
          wallFloors: ['floor-1', 'floor-2'],
          stateMarks: { 'floor-1': aStateMark('here') },
        }),
      ],
    });

    // Act
    const hung = apps.wallAppsOn(snapshot, 'floor-1');

    // Assert
    expect({
      ids: hung.map((app) => app.id),
      line: hung[1]?.stateMark?.line,
      full: apps.wallFull(snapshot, 'floor-1'),
    }).toEqual({ ids: ['own', 'global'], line: 'here', full: false });
  });

  it('says the wall is full at three screens', () => {
    // Arrange
    const snapshot = aSnapshot({
      apps: ['a', 'b', 'c'].map((id) => anApp({ id, wallFloors: ['floor-1'] })),
    });

    // Act
    const full = [apps.wallFull(snapshot, 'floor-1'), apps.wallFull(snapshot, 'floor-2')];

    // Assert
    expect(full).toEqual([true, false]);
  });

  it('reads an app’s status on the wall: running, failed, fine or not run yet', () => {
    // Arrange
    const run = (ok: boolean) => ({
      command: 'refresh',
      at: 't',
      by: 'you' as const,
      ok,
      output: '',
    });

    // Act
    const statuses = [
      apps.wallStatus(anApp({ running: ['refresh'], runs: [run(false)] })),
      apps.wallStatus(anApp({ runs: [run(true), run(false)] })),
      apps.wallStatus(anApp({ runs: [run(false), run(true)] })),
      apps.wallStatus(anApp({ stateMark: aStateMark('fine') })),
      apps.wallStatus(anApp()),
    ];

    // Assert
    expect(statuses).toEqual(['running', 'failed', 'ok', 'ok', 'idle']);
  });

  it('reads a run’s note as the key to word it by, and nothing for one it does not know', () => {
    // Act
    const read = [
      apps.noteText({ kind: 'started', taskId: 't1' }),
      apps.noteText({ kind: 'notStarted' }),
      apps.noteText({ kind: 'notStarted', detail: 'Because.' }),
      apps.noteText('Started its lead: task t1.'),
      apps.noteText({ kind: 'somethingNew' }),
      apps.noteText(undefined),
    ];

    // Assert
    expect(read).toEqual([
      { kind: 'started', params: { kind: 'started', taskId: 't1' } },
      { kind: 'notStarted', params: { kind: 'notStarted' } },
      { kind: 'notStartedBecause', params: { kind: 'notStarted', detail: 'Because.' } },
      undefined,
      undefined,
      undefined,
    ]);
  });
});
