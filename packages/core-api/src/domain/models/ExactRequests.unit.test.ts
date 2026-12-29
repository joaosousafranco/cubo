import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';

import { TestModels } from '../../../test/TestModels';
import type { ProposalKey } from '../ports/ProposalKey';
import { ExactRequests } from './ExactRequests';
import type { ReviewInput } from './ReviewInput';
import { StorageFailure } from './StorageFailure';

const models = new TestModels();
const { exactRequests } = models;
const FOLDER = "floor's folder";

const REQUEST = {
  title: 'npm test',
  toolKind: 'execute' as const,
  options: [
    { id: 'ok', name: 'Allow', kind: 'allow_once' as const },
    { id: 'no', name: 'Reject', kind: 'reject_once' as const },
  ],
};
const INPUT: ReviewInput = { title: 'npm test', input: { command: 'npm test' } };
const START = {
  command: 'npm',
  args: ['test'],
  env: {},
  cwd: '/work',
  taskFolder: '/work',
};

const written = (input: unknown) => JSON.stringify(input, null, 2);

/** A request whose card shows its input written out. */
function shownAs(input: unknown, toolKind: 'execute' | 'edit' | 'other' = 'execute') {
  return {
    request: { ...REQUEST, toolKind, detail: written(input) },
    input: { title: REQUEST.title, input } satisfies ReviewInput,
  };
}

const offered = ({ request, input }: ReturnType<typeof shownAs>) =>
  exactRequests.ofRequest(request, input, FOLDER);

const deep = () => {
  let value: unknown = 'x';
  for (let level = 0; level < 100_000; level += 1) value = [value];
  return value;
};

function withoutKey() {
  const key: ProposalKey = { key: () => Fail(new StorageFailure(new Error('no key'))) };
  return new ExactRequests(models.ruleReviewing, models.payloadSecrets, key, models.requestKinds);
}

describe('ExactRequests', () => {
  describe('ofRequest', () => {
    it('keeps the same digest for the same request, whatever the order of its input', () => {
      // Arrange
      const one = { command: 'npm test', timeout: 5 };
      const other = { timeout: 5, command: 'npm test' };

      // Act
      const digests = [one, other].map((input) => offered(shownAs(input)));

      // Assert
      expect(digests[0]).toMatch(/^[0-9a-f]{64}$/);
      expect(digests[1]).toBe(digests[0]);
    });

    it('keeps the same digest however the card lays the input out', () => {
      // Arrange
      const input = { command: 'npm test', flags: ['a'] };
      const { request, input: full } = shownAs(input);

      // Act
      const digests = [written(input), JSON.stringify(input)].map((detail) =>
        exactRequests.ofRequest({ ...request, detail }, full, FOLDER),
      );

      // Assert
      expect(digests[0]).toBeDefined();
      expect(digests[1]).toBe(digests[0]);
    });

    it.each([
      ['the command itself', 'npm test'],
      ['the command between backticks', '`npm test`'],
    ])('leaves the card’s text out of the digest when it is %s', (_, detail) => {
      // Act
      const digest = exactRequests.ofRequest({ ...REQUEST, detail }, INPUT, FOLDER);

      // Assert
      expect(digest).toBe(exactRequests.ofRequest(REQUEST, INPUT, FOLDER));
    });

    it('leaves the card’s text out of the digest when it repeats what the tool would show', () => {
      // Arrange
      const content = [{ type: 'content', content: { type: 'text', text: 'Runs the tests' } }];
      const input = { ...INPUT, content };

      // Act
      const digests = [{ ...REQUEST, detail: 'Runs the tests' }, REQUEST].map((request) =>
        exactRequests.ofRequest(request, input, FOLDER),
      );

      // Assert
      expect(digests[1]).toBe(digests[0]);
    });

    it.each([
      ['a picture beside its text', [{ type: 'content', content: { type: 'image' } }]],
      ['a terminal beside its text', [{ type: 'terminal', terminalId: 't' }]],
    ])('keeps a card’s text that is not what the tool would show, with %s', (_, content) => {
      // Arrange
      const input = { ...INPUT, content };

      // Act
      const digests = ['Why', 'Why else'].map((detail) =>
        exactRequests.ofRequest({ ...REQUEST, detail }, input, FOLDER),
      );

      // Assert
      expect(digests[0]).toBeDefined();
      expect(digests[1]).not.toBe(digests[0]);
    });

    it.each([
      ['the command as the whole input', 'npm test'],
      ['a part of the input, with no command', { detail: 'npm test' }],
    ])('keeps a card’s text of its own beside %s', (_, input) => {
      // Arrange
      const request = { ...REQUEST, toolKind: 'other' as const };

      // Act
      const digests = ['Why', 'Why else'].map((detail) =>
        exactRequests.ofRequest({ ...request, detail }, { title: 'x', input }, FOLDER),
      );

      // Assert
      expect(digests[0]).toBeDefined();
      expect(digests[1]).not.toBe(digests[0]);
    });

    const base = () => exactRequests.ofRequest(REQUEST, INPUT, FOLDER);
    const allow = (name: string) => [{ ...REQUEST.options[0]!, name }, REQUEST.options[1]!];

    it.each([
      ['another title', { ...REQUEST, title: '`npm test`' }, INPUT],
      ['another kind', { ...REQUEST, toolKind: 'other' as const }, INPUT],
      ['another row of the dial', { ...REQUEST, actionKind: 'outside' as const }, INPUT],
      ['another text', { ...REQUEST, detail: 'x' }, INPUT],
      ['another location', { ...REQUEST, locations: ['a.ts'] }, INPUT],
      ['another tool', REQUEST, { ...INPUT, tool: 'Bash' }],
      ['another one-time allow', { ...REQUEST, options: allow('Allow the whole folder') }, INPUT],
    ])('differs for %s', (_, request, input) => {
      // Act
      const digest = exactRequests.ofRequest(request, input, FOLDER);

      // Assert
      expect(digest).not.toBe(base());
      expect(digest).toBeDefined();
    });

    it('differs between a task with its own copy and one in the floor’s folder', () => {
      // Act
      const digest = exactRequests.ofRequest(REQUEST, INPUT, 'own copy');

      // Assert
      expect(digest).toBeDefined();
      expect(digest).not.toBe(base());
    });

    it.each([
      ['a question', { ...REQUEST, question: true as const }, INPUT],
      ['a plan', { ...REQUEST, toolKind: 'switch_mode' as const }, INPUT],
      ['no one-time allow', { ...REQUEST, options: [REQUEST.options[1]!] }, INPUT],
      [
        'two one-time allows',
        { ...REQUEST, options: [...REQUEST.options, { ...REQUEST.options[0]!, id: 'all' }] },
        INPUT,
      ],
      ['no full text', REQUEST, undefined],
      ['a full text that says nothing of what runs', REQUEST, { title: 'npm test' }],
      ['a command named only by a reason', REQUEST, shownAs({ callId: '1', reason: 'r' }).input],
      ['a full text not read whole', REQUEST, { ...INPUT, unread: true as const }],
      ['a full text cut for its length', REQUEST, { ...INPUT, tooLong: true as const }],
      ['what depends on a page or a shell', REQUEST, { ...INPUT, onceOnly: true as const }],
    ])('is not offered for %s', (_, request, input) => {
      // Act
      const digest = exactRequests.ofRequest(request, input, FOLDER);

      // Assert
      expect(digest).toBeUndefined();
    });

    it('is not offered for an input too deep to write out', () => {
      // Act
      const digest = exactRequests.ofRequest(
        { ...REQUEST, title: 'x' },
        { title: 'x', input: { command: 'x', more: deep() } },
        FOLDER,
      );

      // Assert
      expect(digest).toBeUndefined();
    });

    it('cannot be worked out without the office’s key', () => {
      // Arrange
      const key: ProposalKey = { key: () => Ok('another office’s key') };
      const elsewhere = new ExactRequests(
        models.ruleReviewing,
        models.payloadSecrets,
        key,
        models.requestKinds,
      );

      // Act
      const digests = [exactRequests, elsewhere].map((each) =>
        each.ofRequest(REQUEST, INPUT, FOLDER),
      );

      // Assert
      expect(digests[1]).toBeDefined();
      expect(digests[1]).not.toBe(digests[0]);
    });

    it('is not offered when the office’s key cannot be had', () => {
      // Act
      const digest = withoutKey().ofRequest(REQUEST, INPUT, FOLDER);

      // Assert
      expect(digest).toBeUndefined();
    });
  });

  describe('what the card must show', () => {
    const other = { command: 'node other.js' };

    it.each([
      ['words in place of the command', { detail: 'Runs the usual checks' }, other],
      ['no text at all', {}, other],
      ['a text that was cut', { detail: `${'x'.repeat(1999)}…` }, { command: 'npm test' }],
      ['a variable beside the command', {}, { command: 'npm test', env: { NODE_OPTIONS: '-r x' } }],
      ['a folder beside the command', {}, { command: 'npm test', cwd: '/elsewhere' }],
      ['a switch beside the command', {}, { command: 'npm test', background: true }],
      ['a description that is no text', {}, { command: 'npm test', description: { a: 'b' } }],
      ['arguments it cannot tell apart', {}, { command: 'npm', args: ['test -u'] }],
      ['a command that is not all words', {}, { command: ['npm', 1] }],
      ['another command written out', { detail: written({ command: 'npm test' }) }, other],
      ['a list of commands the card does not write out', {}, ['npm test']],
      ['a second command under the other key', {}, { command: 'npm test', cmd: 'node other.js' }],
      [
        'a description where no command line is shown',
        { toolKind: 'other' as const },
        { query: 'npm test', description: 'and more' },
      ],
    ])('is not offered for %s', (_, shown, input) => {
      // Act
      const digest = exactRequests.ofRequest(
        { ...REQUEST, ...shown },
        { title: 'npm test', input },
        FOLDER,
      );

      // Assert
      expect(digest).toBeUndefined();
    });

    it.each([
      [
        'the command as its title, with words about it',
        { command: 'npm test', description: 'd', timeout: 5 },
      ],
      ['the command and its arguments as one line', { command: 'npm', args: ['test'] }],
      ['the command as a list of words', { command: ['npm', 'test'] }],
      ['the command under its short key', { cmd: 'npm test' }],
      ['the command as the whole input', 'npm test'],
    ])('is offered for %s', (_, input) => {
      // Act
      const digest = exactRequests.ofRequest(REQUEST, { title: 'npm test', input }, FOLDER);

      // Assert
      expect(digest).toBeDefined();
    });

    it('is offered when each part of the input is the card’s title or text', () => {
      // Arrange
      const request = { ...REQUEST, title: 'Run the tests', detail: '/work' };

      // Act
      const digest = exactRequests.ofRequest(
        request,
        { title: request.title, input: { command: request.title, detail: '/work' } },
        FOLDER,
      );

      // Assert
      expect(digest).toBeDefined();
    });

    it('is offered for a connection’s card, which shows the arguments', () => {
      // Arrange
      const request = {
        ...REQUEST,
        title: 'Tickets: create',
        toolKind: 'fetch' as const,
        actionKind: 'outside' as const,
        detail: JSON.stringify({ name: 'a' }),
      };
      const input = { address: 'https://example.test', arguments: { name: 'a' } };

      // Act
      const digest = exactRequests.ofRequest(request, { title: request.title, input }, FOLDER);

      // Assert
      expect(digest).toBeDefined();
    });

    const diff = { type: 'diff', path: 'a.ts', oldText: 'a', newText: 'b' };
    const edit = { file_path: 'a.ts', old_string: 'a', new_string: 'b' };
    const editOf = (input: unknown, content: readonly unknown[]) => {
      const { request, input: full } = shownAs(input, 'edit');
      return exactRequests.ofRequest(request, { ...full, content }, FOLDER);
    };

    it.each([
      ['a change the input holds', edit, [diff]],
      [
        'a new file the input holds',
        { file_path: 'a.ts', content: 'b' },
        [{ ...diff, oldText: null }],
      ],
    ])('is offered for %s', (_, input, content) => {
      // Act
      const digest = editOf(input, content);

      // Assert
      expect(digest).toBeDefined();
    });

    it.each([
      ['an edit that names a file and nothing else', { path: 'a.ts' }, []],
      ['a change the card does not show', { path: 'a.ts', mode: 'patch' }, [diff]],
      ['a change with no input for the card to show', undefined, [diff]],
    ])('is not offered for %s', (_, input, content) => {
      // Act
      const digest = editOf(input, content);

      // Assert
      expect(digest).toBeUndefined();
    });
  });

  describe('ofStart', () => {
    it('keeps the command and its arguments apart, in whichever task’s own folder', () => {
      // Act
      const digests = [
        START,
        { ...START, cwd: '/other', taskFolder: '/other' },
        { ...START, args: ['TEST'] },
        { ...START, command: 'npm test', args: [] },
      ].map((run) => exactRequests.ofStart(run, FOLDER));

      // Assert
      expect(digests[1]).toBe(digests[0]);
      expect(new Set(digests).size).toBe(3);
    });

    it('differs between a task with its own copy and one in the floor’s folder', () => {
      // Act
      const digests = [FOLDER, 'own copy' as const].map((folder) =>
        exactRequests.ofStart(START, folder === 'own copy' ? folder : FOLDER),
      );

      // Assert
      expect(digests[1]).not.toBe(digests[0]);
    });

    it.each([
      ['another folder', { ...START, cwd: '/work/sub' }],
      ['a variable', { ...START, env: { CI: '1' } }],
    ])('is not offered in %s', (_, run) => {
      // Act
      const digest = exactRequests.ofStart(run, FOLDER);

      // Assert
      expect(digest).toBeUndefined();
    });
  });

  describe('sameAs', () => {
    it('gives two cards one row only when the office holds the very same', () => {
      // Act
      const rows = [
        exactRequests.sameAs('one', REQUEST, INPUT),
        exactRequests.sameAs('two', REQUEST, INPUT),
        exactRequests.sameAs('three', { ...REQUEST, title: 'npm test\u200B' }, INPUT),
        exactRequests.sameAs('four', REQUEST, { ...INPUT, input: { command: 'rm' } }),
        exactRequests.sameAs('five', { ...REQUEST, options: [REQUEST.options[0]!] }, INPUT),
      ];

      // Assert
      expect(rows[1]).toBe(rows[0]);
      expect(new Set(rows).size).toBe(4);
    });

    it('gives a question a row it can share, with no full text', () => {
      // Arrange
      const question = { ...REQUEST, question: true as const };

      // Act
      const rows = ['one', 'two'].map((id) => exactRequests.sameAs(id, question, undefined));

      // Assert
      expect(rows[1]).toBe(rows[0]);
    });

    it.each([
      ['with no full text', undefined],
      ['that does not say what runs', { title: 'npm test', input: { reason: 'r' } }],
      ['not read whole', { ...INPUT, unread: true as const }],
      ['cut for its length', { ...INPUT, tooLong: true as const }],
      ['dependent on a page or a shell', { ...INPUT, onceOnly: true as const }],
      ['too deep to write out', { title: 'x', input: { command: 'x', more: deep() } }],
    ])('keeps a request %s on a row of its own', (_, input) => {
      // Act
      const row = exactRequests.sameAs('card-1', REQUEST, input);

      // Assert
      expect(row).toBe('card-1');
    });

    it('tells terminal starts apart by folder and variables, values included', () => {
      // Act
      const rows = [
        START,
        { ...START },
        { ...START, cwd: '/work/sub' },
        { ...START, env: { A: '1' } },
        { ...START, env: { A: '2' } },
      ].map((run) => exactRequests.startSameAs('card', run));

      // Assert
      expect(rows[1]).toBe(rows[0]);
      expect(new Set(rows).size).toBe(4);
    });

    it('gives each card a row of its own when the office’s key cannot be had', () => {
      // Act
      const rows = [
        withoutKey().sameAs('one', REQUEST, INPUT),
        withoutKey().startSameAs('two', START),
      ];

      // Assert
      expect(rows).toEqual(['one', 'two']);
    });
  });

  describe('what a rule shows', () => {
    it('keeps nothing of the request but its cut title, with no token in it', () => {
      // Arrange
      const token = `ghp_${'A1b2C3d4'.repeat(5)}`;

      // Act
      const shown = exactRequests.shown(`Allow: ${token} ${'x'.repeat(200)}`);

      // Assert
      expect(JSON.stringify(shown)).not.toContain(token);
      expect(shown.title).toHaveLength(80);
      expect(shown.text).toBe(shown.title);
    });

    it('never cuts a character in half', () => {
      // Act
      const shown = exactRequests.shown(`${'a'.repeat(79)}😀`);

      // Assert
      expect(shown.title).toBe('a'.repeat(79));
    });
  });
});

describe('ExactRequests, a request its call’s earlier reports filled in', () => {
  const plain = { ...REQUEST, detail: 'npm test' };
  const ofPlain = () => exactRequests.ofRequest(plain, INPUT, FOLDER);

  it('keeps another digest where its own words differ from those filled in', () => {
    // Arrange
    const filled = { ...plain, asAsked: { title: 'Permission requested' } };

    // Act
    const digest = exactRequests.ofRequest(filled, INPUT, FOLDER);

    // Assert
    expect([digest === undefined, digest === ofPlain()]).toEqual([false, false]);
  });

  it('keeps another digest for a reported kind than for its own', () => {
    // Arrange
    const { toolKind: _own, ...bare } = plain;

    // Act
    const digest = exactRequests.ofRequest({ ...bare, reportedKind: 'execute' }, INPUT, FOLDER);

    // Assert
    expect([digest === undefined, digest === ofPlain()]).toEqual([false, false]);
  });

  it('gives its card another row too', () => {
    // Act
    const rows = [plain, { ...plain, asAsked: { title: 'x' } }].map((request) =>
      exactRequests.sameAs('card', request, INPUT),
    );

    // Assert
    expect(new Set(rows).size).toBe(2);
  });

  it.each([
    ['a command', { command: 'npm test' }, true],
    ['no command', { why: 'x' }, false],
  ])('reads a reported command by its kind: with %s', (_, input, offered) => {
    // Arrange
    const { toolKind: _own, ...bare } = REQUEST;
    const request = { ...bare, reportedKind: 'execute' as const, detail: written(input) };

    // Act
    const digest = exactRequests.ofRequest(request, { title: REQUEST.title, input }, FOLDER);

    // Assert
    expect(digest !== undefined).toBe(offered);
  });

  it.each([
    ['reported as a plan', { toolKind: undefined, reportedKind: 'switch_mode' as const }],
    ['part of which was not read', { partlyUnread: true as const }],
    ['whose text was cut, with no ellipsis to show it', { detailCut: 4 }],
  ])('offers nothing on a request %s', (_, given) => {
    // Act
    const digest = exactRequests.ofRequest({ ...plain, ...given }, INPUT, FOLDER);

    // Assert
    expect(digest).toBeUndefined();
  });

  it('gives a card part of which was not read a row of its own', () => {
    // Act
    const row = exactRequests.sameAs('card', { ...plain, partlyUnread: true }, INPUT);

    // Assert
    expect(row).toBe('card');
  });
});

describe('ExactRequests, a command whose description or timeout changed', () => {
  type Given = {
    readonly input?: Record<string, unknown>;
    readonly title?: string;
    readonly description?: unknown;
    readonly toolKind?: 'execute' | 'other';
    readonly content?: readonly unknown[];
    readonly option?: string;
  };

  const textBlock = (text: string) => ({ type: 'content', content: { type: 'text', text } });

  /** A command as a harness sends it, its description repeated as the card's text. */
  function digestOf({
    input = {},
    title = 'npm test',
    description,
    toolKind = 'execute',
    content = [],
    option = 'Allow',
  }: Given = {}) {
    const given = {
      command: 'npm test',
      ...input,
      ...(description === undefined ? {} : { description }),
    };
    const said = typeof description === 'string' ? [textBlock(description)] : [];
    const blocks = [...said, ...content];
    return exactRequests.ofRequest(
      {
        title,
        toolKind,
        ...(typeof description === 'string' ? { detail: description } : {}),
        options: [{ id: 'ok', name: option, kind: 'allow_once' }],
      },
      { title, input: given, ...(blocks.length > 0 ? { content: blocks } : {}) },
      FOLDER,
    );
  }

  it.each<[string, Given]>([
    ['another description', { description: 'Runs every test' }],
    ['no description', {}],
    ['a timeout', { description: 'Runs the tests', input: { timeout: 1000 } }],
    ['another timeout', { input: { timeoutMs: 5 } }],
    ['a timeout under its other name', { input: { timeout_ms: 5 } }],
    ['a description under its other name', { input: { command_description: 'Tests' } }],
  ])('is the very same request with %s', (_, given) => {
    // Act
    const digests = [{ description: 'Runs the tests' }, given].map(digestOf);

    // Assert
    expect(digests[0]).toBeDefined();
    expect(digests[1]).toBe(digests[0]);
  });

  it('is the very same request when its title is the description', () => {
    // Act
    const digests = ['Runs the tests', 'Runs every test'].map((description) =>
      exactRequests.ofRequest(
        { ...REQUEST, title: description, detail: 'npm test' },
        { title: description, input: { command: 'npm test', description } },
        FOLDER,
      ),
    );
    const written = ['Runs the tests', 'Runs every test'].map((description) => {
      const input = { command: 'npm test', description };
      const detail = JSON.stringify(input);
      return exactRequests.ofRequest(
        { ...REQUEST, title: description, detail, asAsked: { title: description, detail } },
        { title: description, input },
        FOLDER,
      );
    });

    // Assert
    expect(digests[0]).toBeDefined();
    expect(digests[1]).toBe(digests[0]);
    expect(written[0]).toBeDefined();
    expect(written[1]).toBe(written[0]);
  });

  it('keeps words of its own that a filled in request was asked with', () => {
    // Act
    const digests = ['Why', 'Why else'].map((detail) =>
      exactRequests.ofRequest(
        { ...REQUEST, asAsked: { title: detail, detail } },
        { title: REQUEST.title, input: { command: 'npm test', description: 'Tests' } },
        FOLDER,
      ),
    );

    // Assert
    expect(digests[0]).toBeDefined();
    expect(digests[1]).not.toBe(digests[0]);
  });

  it.each<[string, Given]>([
    ['the command in another case', { input: { command: 'npm Test' } }],
    ['the command spaced otherwise', { input: { command: 'npm  test' } }],
    ['arguments', { input: { args: ['--watch'] } }],
    ['another folder', { input: { cwd: '/elsewhere' } }],
    ['variables', { input: { env: { NODE_OPTIONS: '--require x' } } }],
    ['a description among its variables', { input: { env: { description: 'x' } } }],
    ['the background switch', { input: { run_in_background: true } }],
    ['the sandbox switch', { input: { dangerouslyDisableSandbox: true } }],
    ['more permissions', { input: { additional_permissions: ['network'] } }],
    ['a server', { input: { serverName: 'x' } }],
    ['an unknown field', { input: { retries: 2 } }],
    ['a description that is not a text', { description: 7 }],
    ['a timeout that is not a number', { input: { timeout: '5' } }],
    ['another title', { title: 'run the tests' }],
    ['another option', { option: 'Allow this folder' }],
    ['another text it would show', { content: [textBlock('and then deploy')] }],
  ])('asks again with %s', (_, given) => {
    // Act
    const digests = [digestOf(), digestOf(given)];

    // Assert
    expect(digests[0]).toBeDefined();
    expect(digests[1]).not.toBe(digests[0]);
  });

  it.each(['script', 'code'])('keeps the description beside a %s to run', (key) => {
    // Act
    const digests = ['Tests', 'Deploys'].map((description) =>
      exactRequests.ofRequest(
        { ...REQUEST, title: 'npm test', detail: description },
        { title: 'npm test', input: { [key]: 'npm test', description } },
        FOLDER,
      ),
    );

    // Assert
    expect(digests[0]).toBeDefined();
    expect(digests[1]).not.toBe(digests[0]);
  });

  it('asks again with a change that holds the description as its text', () => {
    // Arrange
    const change = {
      type: 'diff',
      path: null,
      content: { type: 'text', text: 'Runs the tests' },
    };

    // Act
    const digests = [[], [change]].map((content) =>
      digestOf({ description: 'Runs the tests', content }),
    );

    // Assert
    expect(digests[0]).toBeDefined();
    expect(digests[1]).toBeDefined();
    expect(digests[1]).not.toBe(digests[0]);
  });

  it('keeps the description of a request that runs no command', () => {
    // Act
    const digests = ['Tests', 'Deploys'].map((description) =>
      digestOf({ toolKind: 'other', description }),
    );

    // Assert
    expect(digests[0]).toBeDefined();
    expect(digests[1]).not.toBe(digests[0]);
  });

  it('never matches a rule saved for a command before this was left out', () => {
    // Act
    const digest = digestOf();

    // Assert
    expect(digest).not.toBe('f9eea7260964d1d6200f173e05c44dcd1d1463893244301baaeba128778db282');
  });

  it.each([
    [
      'a request that runs no command',
      'other' as const,
      { command: 'npm test' },
      '62a9bd6f0f952cd890de133f0987d9b8e7a26af37bcb1ace064fd70936219238',
    ],
    [
      'a command that is the whole input',
      'execute' as const,
      'npm test',
      'a156790d6245fbc4268784c44899a1540c2d65a981b7a3bf4ebee16a484f6451',
    ],
  ])('still matches a rule saved before for %s', (_, toolKind, input, saved) => {
    // Act
    const digest = exactRequests.ofRequest(
      { ...REQUEST, toolKind },
      { title: REQUEST.title, input },
      FOLDER,
    );

    // Assert
    expect(digest).toBe(saved);
  });
});
