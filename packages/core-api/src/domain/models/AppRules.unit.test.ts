import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AppRunNote } from '@cubo/contract/kernel/Apps';
import { TestModels } from '../../../test/TestModels';
import { APP_MANIFEST_STEP, APP_PAGE_STEP, APPS_FOLDER, type App } from './App';
import { BUILT_IN_AGENT_TYPES } from './BuiltInAgentTypes';
import { InvalidAppFailure } from './InvalidAppFailure';

const models = new TestModels();

const TYPES = ['software-engineer', 'writer', 'tester'];

const APP = [
  '---',
  'name: release-notes',
  'title: Release notes',
  'description: Collects merged work into the next release notes.',
  'page: page.html',
  'lead: writer',
  '---',
  'Write for the people who use the product.',
  '',
  '## Refresh notes',
  'Run: npm run --silent notes',
  'State: yes',
  '',
  '## Publish',
  'Run: npm run publish-notes',
].join('\n');

const withFields = (fields: string, body = '## Go\nRun: make') => `---\n${fields}\n---\n${body}`;

function anApp(overrides: Partial<App> = {}): App {
  const [manifest] = models.appRules.parseApp(APP, TYPES);
  return {
    ...manifest!,
    id: 'app-1',
    floorId: 'floor-1',
    folder: '/apps/notes',
    grants: {
      page: true,
      lead: true,
      tools: true,
      automations: false,
      commands: ['refresh-notes'],
    },
    runs: [],
    installedAt: '2026-12-12T10:00:00.000Z',
    updatedAt: '2026-12-12T10:00:00.000Z',
    ...overrides,
  };
}

describe('AppRules', () => {
  describe('parseApp', () => {
    it('reads its frontmatter, what its lead should know and its commands', () => {
      // Act
      const [manifest] = models.appRules.parseApp(`﻿${APP.replace(/\n/g, '\r\n')}`, TYPES);

      // Assert
      expect(manifest).toEqual({
        name: 'release-notes',
        title: 'Release notes',
        description: 'Collects merged work into the next release notes.',
        page: 'page.html',
        lead: 'writer',
        instructions: 'Write for the people who use the product.',
        commands: [
          {
            name: 'refresh-notes',
            title: 'Refresh notes',
            run: 'npm run --silent notes',
            state: true,
          },
          { name: 'publish', title: 'Publish', run: 'npm run publish-notes', state: false },
        ],
      });
    });

    it('reads the example app the office ships, led by a built-in type', () => {
      // Arrange
      const text = readFileSync(
        join(process.cwd(), '../../examples/apps/project-pulse/APP.md'),
        'utf8',
      );

      // Act
      const [manifest] = models.appRules.parseApp(
        text,
        BUILT_IN_AGENT_TYPES.map((type) => type.id),
      );

      // Assert
      expect(
        manifest?.commands.map((command) => [command.name, command.run, command.state]),
      ).toEqual([
        ['recent-commits', 'git log --oneline -15', true],
        ['open-changes', 'git status --short', false],
      ]);
    });

    it('takes its name as its title, and a page alone or commands alone', () => {
      // Act
      const [board] = models.appRules.parseApp(
        withFields('name: board\ndescription: A board.\npage: index.HTM', 'Notes.'),
        TYPES,
      );
      const [tool] = models.appRules.parseApp(withFields('name: lint\ndescription: Lints.'), TYPES);

      // Assert
      expect([board, tool]).toEqual([
        {
          name: 'board',
          title: 'board',
          description: 'A board.',
          page: 'index.HTM',
          instructions: 'Notes.',
          commands: [],
        },
        {
          name: 'lint',
          title: 'lint',
          description: 'Lints.',
          instructions: '',
          commands: [{ name: 'go', title: 'Go', run: 'make', state: false }],
        },
      ]);
    });

    it('reads a command that starts its lead, and one that says it does not', () => {
      // Act
      const [manifest] = models.appRules.parseApp(
        withFields(
          'name: board\ndescription: A board.\nlead: writer',
          '## Start\nRun: node board.mjs start\nLead: YES\n## Show\nRun: node board.mjs\nLead: no',
        ),
        TYPES,
      );

      // Assert
      expect(manifest?.commands).toEqual([
        { name: 'start', title: 'Start', run: 'node board.mjs start', state: false, lead: true },
        { name: 'show', title: 'Show', run: 'node board.mjs', state: false },
      ]);
    });

    it('reads the other agent types its commands may hand work to, once each, in brackets or not', () => {
      // Act
      const [listed, bracketed, none] = [
        'leads: tester, software-engineer tester',
        'leads: [tester,writer]',
        'leads:',
      ].map(
        (leads) =>
          models.appRules.parseApp(
            withFields(`name: board\ndescription: A board.\nlead: writer\n${leads}`),
            TYPES,
          )[0],
      );

      // Assert
      expect([listed?.leads, bracketed?.leads, none && 'leads' in none]).toEqual([
        ['tester', 'software-engineer'],
        ['tester', 'writer'],
        false,
      ]);
    });

    it.each([
      ['no frontmatter', 'name: x', 'An APP.md starts with frontmatter'],
      [
        'too long',
        `${withFields('name: x\ndescription: d')}${'x'.repeat(50_001)}`,
        'at most 50000 characters',
      ],
      ['no name', withFields('description: d'), 'lower-case letters'],
      ['a bad name', withFields('name: Not Good\ndescription: d'), 'lower-case letters'],
      [
        'a long title',
        withFields(`name: x\ntitle: ${'t'.repeat(61)}\ndescription: d`),
        'title has at most 60',
      ],
      ['no description', withFields('name: x'), 'needs a description'],
      [
        'a page in a folder',
        withFields('name: x\ndescription: d\npage: ../page.html'),
        'an .html file',
      ],
      ['an unknown lead', withFields('name: x\ndescription: d\nlead: pilot'), 'Its lead "pilot"'],
      [
        'an unknown type in its leads',
        withFields('name: x\ndescription: d\nlead: writer\nleads: tester, pilot'),
        '"pilot" in its leads is not an agent type',
      ],
      [
        'leads without its own lead',
        withFields('name: x\ndescription: d\nleads: tester'),
        'needs its own "lead"',
      ],
      [
        'a command without a name',
        withFields('name: x\ndescription: d', '## !!!\nRun: make'),
        '1 to 60 characters',
      ],
      [
        'a command without run',
        withFields('name: x\ndescription: d', '## Go\nState: yes'),
        'needs a "Run:" line',
      ],
      [
        'a bad state',
        withFields('name: x\ndescription: d', '## Go\nRun: make\nState: maybe'),
        '"yes" or "no"',
      ],
      [
        'a bad lead',
        withFields('name: x\ndescription: d', '## Go\nRun: make\nLead: sometimes'),
        '"Lead:" of "Go" is "yes" or "no"',
      ],
      // biome-ignore lint/suspicious/noTemplateCurlyInString: the shell's own variable syntax, as an APP.md would write it
      ...['node go.js $CUBO_INPUT', 'node go.js "${cubo_input}"', 'go.cmd %Cubo_Input%'].map(
        (run): [string, string, string] => [
          `CUBO_INPUT on the "Run:" line (${run})`,
          withFields('name: x\ndescription: d', `## Go\nRun: ${run}`),
          '"Go" names CUBO_INPUT on its "Run:" line: read CUBO_INPUT inside the script',
        ],
      ),
      [
        'twin commands',
        withFields('name: x\ndescription: d', '## Go\nRun: a\n## go\nRun: b'),
        'Two commands',
      ],
      [
        'nothing to do',
        withFields('name: x\ndescription: d', 'Only words.'),
        'a page, a command or both',
      ],
      [
        'too many commands',
        withFields(
          'name: x\ndescription: d',
          Array.from({ length: 13 }, (_, i) => `## C${i}\nRun: a`).join('\n'),
        ),
        'at most 12 commands',
      ],
    ])('refuses %s', (_, text, message) => {
      // Act
      const [, failure] = models.appRules.parseApp(text, TYPES);

      // Assert
      expect(failure).toEqual(new InvalidAppFailure(expect.stringContaining(message)));
    });
  });

  describe('parseApp names', () => {
    it.each([
      ['a direction override in a title', '## Publish \u202Eenod\nRun: make'],
      ['a line separator in a title', '## Publish\u2028now\nRun: make'],
      ['a control character in a title', '## Publish\u0007\nRun: make'],
      ['a direction override in a Run line', '## Go\nRun: make \u202E# hcuot'],
      ['a lone carriage return in a Run line', '## Go\nRun: make\rtouch x'],
    ])('refuses %s', (_case, body) => {
      // Act
      const [, failure] = models.appRules.parseApp(
        withFields('name: board\ndescription: A board.', body),
        TYPES,
      );

      // Assert
      expect(failure?.message).toMatch(
        /may not hold control characters, line breaks or text-direction characters/,
      );
    });

    it.each([
      ['a direction override', 'Board \u202Eenod'],
      ['a control character', 'Board\u0007'],
    ])('refuses %s in the app’s own title', (_case, title) => {
      // Act
      const [, failure] = models.appRules.parseApp(
        withFields(`name: board\ntitle: ${title}\ndescription: A board.`),
        TYPES,
      );

      // Assert
      expect(failure).toEqual(
        new InvalidAppFailure(
          'An app’s title may not hold control characters, line breaks or text-direction characters.',
        ),
      );
    });

    it.each(['Board\u2028now', 'Board\rDone'])(
      'never takes a title broken over two lines: the app is called by its name (%j)',
      (title) => {
        // Act
        const [manifest] = models.appRules.parseApp(
          withFields(`name: board\ntitle: ${title}\ndescription: A board.`),
          TYPES,
        );

        // Assert
        expect(manifest?.title).toBe('board');
      },
    );

    it('says a title too long is too long before what it holds', () => {
      // Act
      const [, failure] = models.appRules.parseApp(
        withFields(`name: board\ntitle: ${'a'.repeat(60)}\u202E\ndescription: A board.`),
        TYPES,
      );

      // Assert
      expect(failure?.message).toBe("An app's title has at most 60 characters.");
    });

    it('takes joined emoji, Arabic, Hebrew and a tab in a command', () => {
      // Act
      const [manifest] = models.appRules.parseApp(
        withFields(
          'name: board\ndescription: A board.',
          '## Ship \u{1F469}\u200D\u{1F4BB} \u05E4\u05E8 \u0627\u0646\nRun: make\tnotes',
        ),
        TYPES,
      );

      // Assert
      expect(manifest?.commands.map((command) => command.run)).toEqual(['make\tnotes']);
    });
  });

  describe('grants', () => {
    it('keeps only what the app has', () => {
      // Arrange
      const all = {
        page: true,
        lead: true,
        tools: true,
        automations: true,
        commands: ['publish', 'gone'],
      };

      // Act
      const granted = [
        models.appRules.grantsFor(anApp(), all),
        models.appRules.grantsFor({ commands: [] }, all),
        models.appRules.grantsFor(anApp(), {
          page: false,
          lead: false,
          tools: false,
          automations: false,
          commands: [],
        }),
      ];

      // Assert
      expect(granted).toEqual([
        { page: true, lead: true, tools: true, automations: true, commands: ['publish'] },
        { page: false, lead: false, tools: false, automations: false, commands: [] },
        { page: false, lead: false, tools: false, automations: false, commands: [] },
      ]);
    });

    it('switches off a command that changed or is new when installed again', () => {
      // Arrange
      const before = anApp({
        grants: { ...anApp().grants, commands: ['refresh-notes', 'publish'] },
      });
      const [after] = models.appRules.parseApp(
        APP.replace('npm run publish-notes', 'npm run publish-all').concat(
          '\n## Lint\nRun: npm run lint',
        ),
        TYPES,
      );

      // Act
      const grants = models.appRules.regrant(before, after!);

      // Assert
      expect(grants).toEqual({
        page: true,
        lead: true,
        tools: true,
        automations: false,
        commands: ['refresh-notes'],
      });
    });
  });

  describe('regrant', () => {
    it('switches off a command that now starts its lead, or no longer does, when installed again', () => {
      // Arrange
      const [before] = models.appRules.parseApp(
        withFields(
          'name: x\ndescription: d\nlead: writer',
          '## Go\nRun: make\n## Stop\nRun: halt\nLead: yes',
        ),
        TYPES,
      );
      const [after] = models.appRules.parseApp(
        withFields(
          'name: x\ndescription: d\nlead: writer',
          '## Go\nRun: make\nLead: yes\n## Stop\nRun: halt',
        ),
        TYPES,
      );

      // Act
      const grants = models.appRules.regrant(
        { commands: before!.commands, grants: { ...anApp().grants, commands: ['go', 'stop'] } },
        after!,
      );

      // Assert
      expect(grants.commands).toEqual([]);
    });
  });

  describe('leads', () => {
    it('switches off handing work to its lead when the types it may hand work to changed', () => {
      // Arrange
      const read = (leads: string) =>
        models.appRules.parseApp(
          withFields(`name: x\ndescription: d\nlead: writer${leads}`),
          TYPES,
        )[0]!;
      const installed = (leads: string) => ({
        ...read(leads),
        grants: { ...anApp().grants, commands: ['go'] },
      });

      // Act
      const grants = [
        models.appRules.regrant(
          installed('\nleads: tester, software-engineer'),
          read('\nleads: software-engineer tester'),
        ),
        models.appRules.regrant(installed(''), read('')),
        models.appRules.regrant(installed(''), read('\nleads: tester')),
        models.appRules.regrant(installed('\nleads: tester'), read('')),
        models.appRules.regrant(installed('\nleads: tester'), read('\nleads: software-engineer')),
      ].map((each) => each.lead);

      // Assert
      expect(grants).toEqual([true, true, false, false, false]);
    });

    it('switches off handing work to its lead when its own lead changed', () => {
      // Arrange
      const read = (lead: string) =>
        models.appRules.parseApp(withFields(`name: x\ndescription: d\nlead: ${lead}`), TYPES)[0]!;
      const installed = (lead: string) => ({
        ...read(lead),
        grants: { ...anApp().grants, commands: ['go'] },
      });

      // Act
      const grants = [
        models.appRules.regrant(installed('writer'), read('writer')),
        models.appRules.regrant(installed('writer'), read('tester')),
      ].map((each) => each.lead);

      // Assert
      expect(grants).toEqual([true, false]);
    });

    it('lets a command hand work to its own lead and the types it lists, and no other', () => {
      // Arrange
      const app = anApp({ leads: ['tester'] });

      // Act
      const may = ['writer', 'tester', 'software-engineer'].map((type) => [
        models.appRules.mayLead(app, type),
        models.appRules.mayLead(anApp(), type),
      ]);

      // Assert
      expect(may).toEqual([
        [true, true],
        [true, false],
        [false, false],
      ]);
    });
  });

  describe('withRun', () => {
    it('keeps the last runs, the end of their output, and all a state command printed', () => {
      // Arrange
      const old = Array.from({ length: 10 }, (_, i) => ({
        command: 'publish',
        at: `t${i}`,
        by: 'you' as const,
        ok: true,
        output: '',
      }));
      const app = anApp({ runs: old, state: 'before' });
      const [refresh, publish] = app.commands;
      const run = {
        command: 'refresh-notes',
        at: 'now',
        by: 'tool' as const,
        ok: true,
        output: `${'a'.repeat(10)}${'b'.repeat(4000)}`,
      };

      // Act
      const stated = models.appRules.withRun(app, refresh!, run, 's'.repeat(30_000), 'floor-1');
      const plain = models.appRules.withRun(
        app,
        publish!,
        { ...run, command: 'publish' },
        'printed',
        'floor-1',
      );
      const failed = models.appRules.withRun(
        app,
        refresh!,
        { ...run, ok: false },
        undefined,
        'floor-1',
      );

      // Assert
      expect({
        runs: stated.runs.map((each) => each.at),
        output: stated.runs.at(-1)?.output,
        state: stated.state?.length,
        stateAt: [stated.stateAt, plain.stateAt],
        // A run changes nothing of the app's version, which is what has its page read again.
        updatedAt: [stated.updatedAt, plain.updatedAt],
        plain: plain.state,
        failed: failed.state,
      }).toEqual({
        runs: ['t1', 't2', 't3', 't4', 't5', 't6', 't7', 't8', 't9', 'now'],
        output: 'b'.repeat(4000),
        state: 30_000,
        stateAt: ['now', undefined],
        updatedAt: [app.updatedAt, app.updatedAt],
        plain: 'before',
        failed: 'before',
      });
    });
  });

  describe('a global app', () => {
    it('is on every floor, and keeps what a state command printed on each floor', () => {
      // Arrange
      const app = models.appRules.withGlobal(anApp({ state: 'own' }), true, 'later');
      const [refresh] = app.commands;
      const run = {
        command: 'refresh-notes',
        at: 'now',
        by: 'you' as const,
        ok: true,
        output: 'web',
      };

      // Act
      const ran = models.appRules.withRun(
        models.appRules.withRun(app, refresh!, run, 'web', 'floor-2'),
        refresh!,
        run,
        'docs',
        'floor-3',
      );

      // Assert
      expect({
        on: [
          models.appRules.availableOn(app, 'floor-1'),
          models.appRules.availableOn(app, 'floor-9'),
          models.appRules.availableOn(anApp(), 'floor-9'),
        ],
        states: [
          models.appRules.stateOn(ran, 'floor-1'),
          models.appRules.stateOn(ran, 'floor-2'),
          models.appRules.stateOn(ran, 'floor-3'),
          models.appRules.stateOn(ran, 'floor-4'),
        ],
        statesAt: ran.statesAt,
        updatedAt: app.updatedAt,
      }).toEqual({
        on: [true, true, false],
        states: ['own', 'web', 'docs', undefined],
        statesAt: { 'floor-2': 'now', 'floor-3': 'now' },
        updatedAt: 'later',
      });
    });

    it('goes back to its own floor, leaving what it printed on the others', () => {
      // Arrange
      const app = anApp({
        global: true,
        state: 'own',
        states: { 'floor-2': 'web' },
        statesAt: { 'floor-2': 'then' },
      });

      // Act
      const local = models.appRules.withGlobal(app, false, 'later');

      // Assert
      expect({
        global: local.global,
        state: local.state,
        states: local.states,
        statesAt: local.statesAt,
        at: local.updatedAt,
      }).toEqual({
        global: undefined,
        state: 'own',
        states: undefined,
        statesAt: undefined,
        at: 'later',
      });
    });
  });

  describe('the floor wall', () => {
    it('hangs the app on a floor’s wall and takes it down, each floor on its own', () => {
      // Arrange
      const app = anApp({ global: true });

      // Act
      const hung = models.appRules.withWall(
        models.appRules.withWall(app, 'floor-2', true, 'then'),
        'floor-1',
        true,
        'later',
      );
      const again = models.appRules.withWall(hung, 'floor-1', true, 'later');
      const down = models.appRules.withWall(hung, 'floor-2', false, 'last');

      // Assert
      expect({
        hung: [hung.wallFloors, hung.updatedAt],
        again: again.wallFloors,
        down: [down.wallFloors, down.updatedAt],
        allDown: models.appRules.withWall(
          models.appRules.withWall(down, 'floor-1', false, 'end'),
          'floor-1',
          false,
          'end',
        ).wallFloors,
      }).toEqual({
        hung: [['floor-2', 'floor-1'], 'later'],
        again: ['floor-2', 'floor-1'],
        down: [['floor-1'], 'last'],
        allDown: undefined,
      });
    });

    it('is on a floor’s wall only while it is on that floor', () => {
      // Arrange
      const app = anApp({ wallFloors: ['floor-1', 'floor-2'] });

      // Act
      const on = [
        models.appRules.onWallOf(app, 'floor-1'),
        models.appRules.onWallOf(app, 'floor-2'),
        models.appRules.onWallOf(anApp(), 'floor-1'),
      ];

      // Assert
      expect(on).toEqual([true, false, false]);
    });

    it('leaves the other floors’ walls when it goes back to its own floor', () => {
      // Arrange
      const both = anApp({ global: true, wallFloors: ['floor-2', 'floor-1'] });
      const other = anApp({ global: true, wallFloors: ['floor-2'] });

      // Act
      const walls = [
        models.appRules.withGlobal(both, false, 'later').wallFloors,
        models.appRules.withGlobal(other, false, 'later').wallFloors,
      ];

      // Assert
      expect(walls).toEqual([['floor-1'], undefined]);
    });

    it('is not on any wall as a copy on another floor', () => {
      // Arrange
      const app = anApp({ wallFloors: ['floor-1'] });

      // Act
      const copy = models.appRules.copyOf(app, 'app-2', 'floor-2', 'later');

      // Assert
      expect(copy.wallFloors).toBeUndefined();
    });
  });

  describe('copyOf', () => {
    it('copies what the app is and may do to another floor, without its runs, its state or being global', () => {
      // Arrange
      const app = anApp({
        global: true,
        state: 'own',
        states: { 'floor-2': 'web' },
        stateAt: 'then',
        statesAt: { 'floor-2': 'then' },
        runs: [{ command: 'publish', at: 't', by: 'you', ok: true, output: '' }],
      });

      // Act
      const copy = models.appRules.copyOf(app, 'app-2', 'floor-2', 'later');

      // Assert
      expect(copy).toEqual({
        ...anApp(),
        id: 'app-2',
        floorId: 'floor-2',
        runs: [],
        installedAt: 'later',
        updatedAt: 'later',
      });
    });
  });

  describe('appView', () => {
    it('shows the app without its page or states, with a mark of each state: when it was printed and its first line', () => {
      // Arrange
      const app = anApp({
        global: true,
        pageHtml: '<p>board</p>',
        state: `${'o'.repeat(300)}\nsecond line`,
        stateAt: 'at-own',
        states: { 'floor-2': 'web\nmore', 'floor-3': 'docs' },
        statesAt: { 'floor-2': 'at-web' },
      });

      // Act
      const view = models.appRules.appView(app, ['refresh-notes']);

      // Assert
      expect(view).toEqual({
        ...anApp(),
        global: true,
        stateMark: { at: 'at-own', line: 'o'.repeat(200) },
        stateMarks: {
          'floor-2': { at: 'at-web', line: 'web' },
          'floor-3': { at: '2026-12-12T10:00:00.000Z', line: 'docs' },
        },
        running: ['refresh-notes'],
      });
    });

    it('writes out what would not show in the title of an app installed before it was refused, and in its notes', () => {
      // Arrange
      const at = '2026-12-12T10:00:00.000Z';
      const run = { command: 'refresh-notes', at, by: 'page' as const, ok: true, output: '' };
      const app = anApp({
        title: 'Board \u202Eenod',
        runs: [
          { ...run, note: { kind: 'leadOff', app: 'Board \u202Eenod' } },
          { ...run, note: { kind: 'nothingPrinted' } },
          run,
        ],
      });

      // Act
      const view = models.appRules.appView(app, []);

      // Assert
      expect({ title: view.title, notes: view.runs.map((each) => each.note) }).toEqual({
        title: 'Board \\u202eenod',
        notes: [
          { kind: 'leadOff', app: 'Board \\u202eenod' },
          { kind: 'nothingPrinted' },
          undefined,
        ],
      });
    });

    it('carries no mark for an app that has printed no state, and its install time for one kept before marks', () => {
      // Act
      const views = [
        models.appRules.appView(anApp(), []),
        models.appRules.appView(anApp({ state: 'kept' }), []),
      ];

      // Assert
      expect(views).toEqual([
        { ...anApp(), running: [] },
        { ...anApp(), stateMark: { at: '2026-12-12T10:00:00.000Z', line: 'kept' }, running: [] },
      ]);
    });
  });

  describe('madeGrants', () => {
    it('lets an app an agent made show its page, ask its lead and run each command, but not through tools or automations', () => {
      // Act
      const grants = models.appRules.madeGrants(anApp());

      // Assert
      expect(grants).toEqual({
        page: true,
        lead: true,
        tools: false,
        automations: false,
        commands: ['refresh-notes', 'publish'],
      });
    });

    it('leaves the lead and the commands that start it off for an app whose commands hand work to a lead', () => {
      // Arrange
      const [listsLeads] = models.appRules.parseApp(
        withFields('name: x\ndescription: d\nlead: writer\nleads: tester', '## Go\nRun: make'),
        TYPES,
      );
      const [startsLead] = models.appRules.parseApp(
        withFields(
          'name: x\ndescription: d\nlead: writer',
          '## Go\nRun: make\n## Ask\nRun: ask\nLead: yes',
        ),
        TYPES,
      );

      // Act
      const grants = [
        models.appRules.madeGrants(listsLeads!),
        models.appRules.madeGrants(startsLead!),
      ];

      // Assert
      expect(grants).toEqual([
        { page: false, lead: false, tools: false, automations: false, commands: ['go'] },
        { page: false, lead: false, tools: false, automations: false, commands: ['go'] },
      ]);
    });
  });

  describe('buildBrief', () => {
    it('tells the person what the user wants, how an app is written and how it comes onto the floor', () => {
      // Act
      const brief = models.appRules.buildBrief('A board of the open pull requests');

      // Assert
      expect({
        start: brief.startsWith(
          '[New app] Make an app for this floor, as the user describes it:\n\nA board of the open pull requests',
        ),
        folder: brief.includes(`${APPS_FOLDER}/<name>/`),
        tool: brief.includes('`apps_install`'),
        messages: ['cubo:state', 'cubo:run'].every((message) => brief.includes(message)),
        unlimited: brief.includes('with no size limit'),
        running: brief.includes('`running` is an array of the names of the commands running now'),
        input: brief.includes('may add `input`') && brief.includes('the env var `CUBO_INPUT`'),
        inputNotOnRun: brief.includes('Never put `CUBO_INPUT` on the `Run:` line'),
        lead: brief.includes('`Lead: yes` when what it prints is a request for its lead'),
        namedLead: brief.includes('first printed line is `Lead: <agent type id>`'),
        leads: brief.includes('`leads` (the other agent types'),
      }).toEqual({
        start: true,
        folder: true,
        tool: true,
        messages: true,
        unlimited: true,
        running: true,
        input: true,
        inputNotOnRun: true,
        lead: true,
        namedLead: true,
        leads: true,
      });
    });
  });

  describe('buildChangeBrief', () => {
    it('tells the person which app to change, in which folder, how it is written, and to keep its name', () => {
      // Arrange
      const app = {
        title: 'Release notes',
        name: 'release-notes',
        folder: '/work/web/.cubo/apps/release-notes',
      };

      // Act
      const brief = models.appRules.buildChangeBrief(app, 'Add a button that publishes');

      // Assert
      expect({
        start: brief.startsWith(
          '[Change app] Change the app “Release notes” (release-notes) as the user asks:\n\nAdd a button that publishes',
        ),
        folder: brief.includes('`/work/web/.cubo/apps/release-notes`'),
        steps: [APP_MANIFEST_STEP, APP_PAGE_STEP].every((step) => brief.includes(step)),
        keep: brief.includes(
          'Keep its `name`; call the office tool `apps_install` with the same folder: it updates the app, and a changed command starts switched off until the user switches it on.',
        ),
      }).toEqual({ start: true, folder: true, steps: true, keep: true });
    });
  });

  describe('a global app’s brief', () => {
    it('has the person write it in the user’s apps folder and put it on every floor', () => {
      // Act
      const brief = models.appRules.buildBrief('A changelog board', {
        global: true,
        folder: '/home/me/apps',
      });

      // Assert
      expect({
        start: brief.startsWith('[New app] Make an app for every floor'),
        folder: brief.includes("in the user's apps folder `/home/me/apps`"),
        project: brief.includes(APPS_FOLDER),
        install: brief.includes('`apps_install` with the folder and `global: true`'),
        commands: brief.includes('keep them to what every project has'),
      }).toEqual({ start: true, folder: true, project: false, install: true, commands: true });
    });
  });

  describe('leadRequest', () => {
    describe('happy path', () => {
      it('reads the agent type a first `Lead:` line names, and the request after it', () => {
        // Act
        const requests = [
          models.appRules.leadRequest('Lead: tech-lead\r\nLead card abc\nThen run done abc'),
          models.appRules.leadRequest('  lead:writer  \n\nBuild it'),
        ];

        // Assert
        expect(requests).toEqual([
          { agentTypeId: 'tech-lead', request: 'Lead card abc\nThen run done abc' },
          { agentTypeId: 'writer', request: 'Build it' },
        ]);
      });

      it('names no agent type when the first line is not a `Lead:` line', () => {
        // Act
        const requests = [
          models.appRules.leadRequest('  Lead card abc\nLead: writer  '),
          models.appRules.leadRequest('   '),
        ];

        // Assert
        expect(requests).toEqual([{ request: 'Lead card abc\nLead: writer' }, { request: '' }]);
      });
    });

    describe('error handling', () => {
      it('names no agent type when a first `Lead:` line is empty or not one agent type id', () => {
        // Act
        const requests = [
          models.appRules.leadRequest('Lead:\nGo'),
          models.appRules.leadRequest('Lead: product owner'),
          models.appRules.leadRequest('Lead: Writer'),
        ];

        // Assert
        expect(requests).toEqual([
          { request: 'Lead:\nGo' },
          { request: 'Lead: product owner' },
          { request: 'Lead: Writer' },
        ]);
      });
    });
  });

  describe('leadBrief', () => {
    it('tells a global app’s lead its state on the floor it is asked on', () => {
      // Act
      const brief = models.appRules.leadBrief(
        anApp({ global: true, state: 'own', states: { 'floor-2': 'web' } }),
        'Go',
        'floor-2',
      );

      // Assert
      expect(brief).toContain('Its state now:\nweb');
    });

    it('tells the lead the app, what it knows, its granted commands, its state and the request', () => {
      // Act
      const briefs = [
        models.appRules.leadBrief(anApp({ state: 'v2: 3 changes' }), 'Write the notes'),
        models.appRules.leadBrief(
          anApp({ instructions: '', grants: { ...anApp().grants, commands: [] } }),
          'Hello',
        ),
      ];

      // Assert
      expect(briefs).toEqual([
        [
          '[App: Release notes] You lead the app “Release notes” on this floor: Collects merged work into the next release notes.',
          'Write for the people who use the product.',
          'Its commands, which the user lets run:\n- Refresh notes: `npm run --silent notes`',
          'Its state now:\nv2: 3 changes',
          'The user asks:\nWrite the notes',
        ].join('\n\n'),
        [
          '[App: Release notes] You lead the app “Release notes” on this floor: Collects merged work into the next release notes.',
          'The user asks:\nHello',
        ].join('\n\n'),
      ]);
    });
  });

  describe('noteText', () => {
    it('words each note of a lead hand-off for the agents that read it', () => {
      // Arrange
      const notes: AppRunNote[] = [
        { kind: 'started', taskId: 't1' },
        { kind: 'appRemoved' },
        { kind: 'nothingPrinted' },
        { kind: 'noLead', app: 'Board' },
        { kind: 'leadOff', app: 'Board' },
        { kind: 'leadNotAllowed', app: 'Board', agentType: 'ghost' },
        { kind: 'unknownAgentType', agentType: 'ghost' },
        { kind: 'agentTypesUnread' },
        { kind: 'notStarted' },
        { kind: 'notStarted', detail: 'No one can lead it.' },
      ];

      // Act
      const texts = notes.map((note) => models.appRules.noteText(note));

      // Assert
      expect(texts).toEqual([
        'Started its lead: task t1.',
        'The app was removed while its command ran, so its lead did not start.',
        'It printed nothing, so its lead did not start.',
        'Board has no lead, so no lead started.',
        'Board may not hand work to its lead, so its lead did not start.',
        'Its lead did not start: "ghost" is not one of the agent types Board may hand work to.',
        'Its lead did not start: "ghost" is not an agent type of the office.',
        'Its lead did not start: the office could not read its agent types.',
        'Its lead did not start: the office could not start its task.',
        'Its lead did not start: No one can lead it.',
      ]);
    });
  });
});
