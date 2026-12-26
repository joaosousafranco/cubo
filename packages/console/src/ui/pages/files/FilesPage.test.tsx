import type { FileContentView } from '@cubo/contract/contract/Files';
import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import type { BindingType } from '@jsfsi-core/ts-react';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aFloor, aSnapshot } from '../../../../test/fixtures';
import { locationSpy, renderWithOffice } from '../../../../test/renderWithOffice';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import { DocumentsService } from '../../../domain/services/documents-service/DocumentsService';
import { MAX_DIFF_LINES } from '../../components/files/FileViewer';
import i18n from '../../i18n/i18n';
import { FilesPage } from './FilesPage';

const text = (value: string): FileContentView => ({
  kind: 'text',
  text: value,
  size: value.length,
});

function aClient() {
  const client = new FakeOfficeClient();
  client.listings = {
    'floor:': {
      entries: [
        { name: 'src', path: 'src', kind: 'folder' },
        { name: 'empty', path: 'empty', kind: 'folder' },
        { name: 'broken', path: 'broken', kind: 'folder' },
        { name: 'README.md', path: 'README.md', kind: 'file', size: 9 },
        { name: 'notes.txt', path: 'notes.txt', kind: 'file', size: 3 },
      ],
      truncated: true,
    },
    'floor:src': {
      entries: [{ name: 'app.ts', path: 'src/app.ts', kind: 'file', size: 11 }],
      truncated: false,
    },
    'floor:empty': { entries: [], truncated: false },
  };
  client.contents = {
    'floor:README.md': text('# Orders\nline 2\n'),
    'floor:notes.txt': text('abc'),
    'floor:src/app.ts': text('export const a = 1;\n'),
  };
  client.changes = { floor: [] };
  return client;
}

function renderPage(
  client = aClient(),
  route = '/floors/floor-1/files',
  overrides: BindingType<unknown>[] = [],
) {
  return renderWithOffice(<FilesPage />, {
    client,
    route,
    path: '/floors/:floorId/files',
    overrides,
  });
}

const tree = () => screen.getByRole('tree', { name: 'Workspace files' });
const viewer = () => screen.getByRole('region', { name: 'File viewer' });

describe('FilesPage', () => {
  describe('the tree', () => {
    it('lists the workspace, folders first, and says when it shows only part of it', async () => {
      // Act
      renderPage();

      // Assert
      expect(
        await within(tree()).findByRole('treeitem', { name: 'README.md' }),
      ).toBeInTheDocument();
      expect({
        items: within(tree())
          .getAllByRole('treeitem')
          .map((item) => item.textContent),
        truncated: screen.getByText('Only the first 5 entries are shown.'),
        root: screen.getByText('/work/orders-api'),
      }).toEqual({
        items: ['src', 'empty', 'broken', 'README.md', 'notes.txt'],
        truncated: expect.anything(),
        root: expect.anything(),
      });
    });

    it('says Cubo may not read a folder the account may not list, with its path', async () => {
      // Arrange
      const client = aClient();
      const list = client.listFiles.bind(client);
      vi.spyOn(client, 'listFiles').mockImplementation((file) =>
        file.path === 'broken'
          ? Promise.resolve(
              Fail(new OfficeFailure({ name: 'FileNotReadableFailure', path: 'broken' })),
            )
          : list(file),
      );
      const { user } = renderPage(client);

      // Act
      await user.click(await within(tree()).findByRole('treeitem', { name: 'broken' }));

      // Assert
      expect(
        await within(tree()).findByText(
          'Cubo may not read broken. Give your account access to it, then try again.',
        ),
      ).toBeInTheDocument();
    });

    it('opens and closes folders, an empty one and one that cannot be read included', async () => {
      // Arrange
      const { user } = renderPage();
      const src = await within(tree()).findByRole('treeitem', { name: 'src' });

      // Act
      await user.click(src);
      await user.click(within(tree()).getByRole('treeitem', { name: 'empty' }));
      await user.click(within(tree()).getByRole('treeitem', { name: 'broken' }));
      const opened = await within(tree()).findByRole('treeitem', { name: 'app.ts' });
      await user.click(src);

      // Assert
      expect({
        opened: opened.textContent,
        empty: screen.getByText('This folder is empty.'),
        broken: screen.getByText('This could not be read.'),
        closed: within(tree()).queryByRole('treeitem', { name: 'app.ts' }),
        expanded: src.getAttribute('aria-expanded'),
      }).toEqual({
        opened: 'app.ts',
        empty: expect.anything(),
        broken: expect.anything(),
        closed: null,
        expanded: 'false',
      });
    });

    it('reads the workspace again, and the file shown, on a refresh', async () => {
      // Arrange
      const client = aClient();
      const { user } = renderPage(client);
      await user.click(await within(tree()).findByRole('treeitem', { name: 'README.md' }));
      await within(viewer()).findByText('README.md');
      client.fileRequests.length = 0;

      // Act
      await user.click(screen.getByRole('button', { name: 'Refresh' }));

      // Assert
      await waitFor(() =>
        expect([...client.fileRequests].sort()).toEqual([
          'changes floor',
          'list floor:',
          'read floor:README.md',
          'workspaces floor-1',
        ]),
      );
    });

    it('reads an opened folder once, and nothing more once it is gone', async () => {
      // Arrange
      const client = aClient();
      const { user, unmount } = renderPage(client);
      const src = await within(tree()).findByRole('treeitem', { name: 'src' });
      await user.click(src);
      await within(tree()).findByRole('treeitem', { name: 'app.ts' });
      await user.click(src);

      // Act
      await user.click(src);
      await user.click(screen.getByRole('button', { name: 'Refresh' }));
      unmount();

      // Assert
      expect(client.fileRequests.filter((request) => request === 'list floor:src')).toHaveLength(2);
    });

    it('shows nothing of a floor that is not there', () => {
      // Act
      renderWithOffice(<FilesPage />, {
        snapshot: aSnapshot({ floors: [] }),
        route: '/floors/nope/files',
        path: '/floors/:floorId/files',
      });

      // Assert
      expect(locationSpy.current).toBe('/');
    });
  });

  describe('the viewer', () => {
    it('asks for a file, then shows its text with line numbers, highlighted', async () => {
      // Arrange
      const { user } = renderPage();

      // Act
      await user.click(await within(tree()).findByRole('treeitem', { name: 'src' }));
      await user.click(await within(tree()).findByRole('treeitem', { name: 'app.ts' }));

      // Assert
      await waitFor(() => expect(viewer().querySelector('code.hljs')).not.toBeNull());
      expect({
        selected: within(tree())
          .getByRole('treeitem', { name: 'app.ts' })
          .getAttribute('aria-selected'),
        size: within(viewer()).getByText('20 B'),
        gutter: viewer().querySelector('pre[aria-hidden]')?.textContent,
      }).toEqual({ selected: 'true', size: expect.anything(), gutter: '1' });
    });

    it('opens the file the address asks for, with the folders above it, and leaves the address clean', async () => {
      // Act
      renderPage(aClient(), '/floors/floor-1/files?open=src%2Fapp.ts');

      // Assert
      expect(await within(tree()).findByRole('treeitem', { name: 'app.ts' })).toBeInTheDocument();
      await waitFor(() => expect(viewer().querySelector('code.hljs')).not.toBeNull());
      expect(locationSpy.current).toBe('/floors/floor-1/files');
    });

    it('goes back to the tree from a file, for screens with room for only one of them', async () => {
      // Arrange
      const { user } = renderPage();
      await user.click(await within(tree()).findByRole('treeitem', { name: 'notes.txt' }));
      await within(viewer()).findByText('abc');

      // Act
      await user.click(within(viewer()).getByRole('button', { name: 'All files' }));

      // Assert
      expect(
        within(tree()).getByRole('treeitem', { name: 'notes.txt' }).getAttribute('aria-selected'),
      ).toBe('false');
    });

    it('shows plain text without a known language, and says when a file cannot be shown', async () => {
      // Arrange
      const client = aClient();
      client.contents['floor:notes.txt'] = text('one\ntwo');
      const { user } = renderPage(client);

      // Act
      await user.click(await within(tree()).findByRole('treeitem', { name: 'notes.txt' }));
      const plain = await within(viewer()).findByText('one two', {
        normalizer: (value) => value.replace(/\n/g, ' '),
      });
      client.contents['floor:notes.txt'] = { kind: 'binary', size: 4 };
      await user.click(within(tree()).getByRole('treeitem', { name: 'notes.txt' }));
      const binary = await within(viewer()).findByText(/This file is not text/);
      client.contents['floor:notes.txt'] = { kind: 'tooLarge', size: 3 * 1024 * 1024 };
      await user.click(within(tree()).getByRole('treeitem', { name: 'notes.txt' }));
      const large = await within(viewer()).findByText(/too large to show here \(3\.0 MB\)/);
      delete client.contents['floor:notes.txt'];
      await user.click(within(tree()).getByRole('treeitem', { name: 'notes.txt' }));
      const failed = await within(viewer()).findByText('This could not be read.');

      // Assert
      expect([plain, binary, large, failed].every(Boolean)).toBe(true);
    });

    it('shows only the file asked for last, when an earlier one answers late', async () => {
      // Arrange
      renderPage();
      const readme = await within(tree()).findByRole('treeitem', { name: 'README.md' });
      const notes = within(tree()).getByRole('treeitem', { name: 'notes.txt' });

      // Act
      fireEvent.click(readme);
      fireEvent.click(notes);

      // Assert
      expect(await within(viewer()).findByText('notes.txt')).toBeInTheDocument();
      await waitFor(() => expect(within(viewer()).queryByText('README.md')).toBeNull());
    });

    it('opens a file in its program', async () => {
      // Arrange
      const client = aClient();
      const { user } = renderPage(client);
      await user.click(await within(tree()).findByRole('treeitem', { name: 'README.md' }));

      // Act
      await user.click(
        await within(viewer()).findByRole('button', { name: 'Open in its program' }),
      );

      // Assert
      expect(client.commands).toEqual([
        {
          name: 'files.open',
          input: { floorId: 'floor-1', workspaceId: 'floor', path: 'README.md' },
        },
      ]);
    });

    it.each([
      ['logo.png', 'img'],
      ['demo.mp4', 'video'],
      ['theme.mp3', 'audio'],
      ['report.pdf', 'iframe'],
    ])('shows %s as the browser loads it', async (name, tag) => {
      // Arrange
      const client = aClient();
      client.listings['floor:'] = {
        entries: [{ name, path: name, kind: 'file', size: 1 }],
        truncated: false,
      };
      const { user } = renderPage(client);

      // Act
      await user.click(await within(tree()).findByRole('treeitem', { name }));

      // Assert
      await waitFor(() =>
        expect(viewer().querySelector(tag)?.getAttribute('src')).toBe(`/raw/floor/${name}`),
      );
    });

    it.each([['logo.png'], ['index.html']])(
      'says %s could not be shown when the office gives no address for it',
      async (name) => {
        // Arrange
        const client = aClient();
        client.rawUrlFailure = new OfficeFailure({ name: 'UnauthorizedFailure' });
        client.listings['floor:'] = {
          entries: [{ name, path: name, kind: 'file', size: 1 }],
          truncated: false,
        };
        const { user } = renderPage(client);

        // Act
        await user.click(await within(tree()).findByRole('treeitem', { name }));

        // Assert
        expect(await within(viewer()).findByText('This could not be read.')).toBeTruthy();
      },
    );

    it('draws slides', async () => {
      // Arrange
      const client = aClient();
      client.listings['floor:'] = {
        entries: [{ name: 'deck.pptx', path: 'deck.pptx', kind: 'file' }],
        truncated: false,
      };
      const deck = {
        width: 960,
        height: 540,
        slides: [{ background: '#ffffff', backgroundImage: null, items: [] }],
        urls: [],
      };
      const openDeck = vi.fn<DocumentsService['openDeck']>().mockResolvedValue(Ok(deck));
      const documents = mock<DocumentsService>({ openDeck, closeDeck: vi.fn() });
      const { user } = renderPage(client, undefined, [
        { type: DocumentsService, instance: documents },
      ]);

      // Act
      await user.click(await within(tree()).findByRole('treeitem', { name: 'deck.pptx' }));

      // Assert
      expect(
        await within(viewer()).findByRole('region', { name: /^A presentation of 1 slide/ }),
      ).toBeInTheDocument();
      expect(openDeck).toHaveBeenCalledWith('/raw/floor/deck.pptx');
    });

    it('runs a web page sandboxed, and shows its source', async () => {
      // Arrange
      const client = aClient();
      client.listings['floor:'] = {
        entries: [
          { name: 'index.html', path: 'index.html', kind: 'file' },
          { name: 'other.html', path: 'other.html', kind: 'file' },
        ],
        truncated: false,
      };
      client.contents['floor:index.html'] = text('<h1>Hi</h1>');
      const { user } = renderPage(client);
      await user.click(await within(tree()).findByRole('treeitem', { name: 'index.html' }));
      const frame = await within(viewer()).findByTitle('index.html');

      // Act
      await user.click(within(viewer()).getByRole('radio', { name: 'Source' }));
      const source = await within(viewer()).findByText('Hi', { exact: false });
      await user.click(within(viewer()).getByRole('radio', { name: 'Preview' }));
      await user.click(within(viewer()).getByRole('radio', { name: 'Source' }));
      client.fileRequests.length = 0;

      // Assert
      expect({
        sandbox: frame.getAttribute('sandbox'),
        src: frame.getAttribute('src'),
        source: source.closest('code')?.className,
        again: client.fileRequests,
      }).toEqual({
        sandbox: 'allow-scripts allow-forms allow-modals allow-popups allow-downloads',
        src: '/raw/floor/index.html',
        source: 'hljs',
        again: [],
      });
    });

    it('keeps waiting for a source that cannot be read, and drops one for a page no longer shown', async () => {
      // Arrange
      const client = aClient();
      client.listings['floor:'] = {
        entries: [
          { name: 'index.html', path: 'index.html', kind: 'file' },
          { name: 'notes.txt', path: 'notes.txt', kind: 'file' },
        ],
        truncated: false,
      };
      const { user } = renderPage(client);
      await user.click(await within(tree()).findByRole('treeitem', { name: 'index.html' }));
      await within(viewer()).findByTitle('index.html');

      // Act
      await user.click(within(viewer()).getByRole('radio', { name: 'Source' }));
      const waiting = within(viewer()).queryByText('Loading…')?.textContent;
      client.contents['floor:index.html'] = text('<p>late</p>');
      fireEvent.click(within(viewer()).getByRole('radio', { name: 'Preview' }));
      fireEvent.click(within(viewer()).getByRole('radio', { name: 'Source' }));
      fireEvent.click(within(tree()).getByRole('treeitem', { name: 'notes.txt' }));

      // Assert
      expect({ waiting, after: await within(viewer()).findByText('abc') }).toEqual({
        waiting: 'Loading…',
        after: expect.anything(),
      });
    });
  });

  describe('changes', () => {
    function changedClient() {
      const client = aClient();
      client.changes = {
        floor: [
          { path: 'README.md', change: 'modified' },
          { path: 'src/old.ts', change: 'deleted' },
          { path: 'logo.png', change: 'added' },
        ],
      };
      client.diffs = {
        'floor:README.md': { kind: 'text', before: '# Orders\n', after: '# Orders\nline 2\n' },
        'floor:src/old.ts': { kind: 'text', before: 'old\n', after: '' },
      };
      return client;
    }

    it('lists the changed files, marks them in the tree, and opens a change on its diff', async () => {
      // Arrange
      const { user } = renderPage(changedClient());
      const changes = await screen.findByRole('region', { name: 'Changes' });

      // Act
      await user.click(within(changes).getByRole('button', { name: /README\.md/ }));

      // Assert
      const table = await within(viewer()).findByRole('table', { name: 'Changes to README.md' });
      expect({
        rows: within(table)
          .getAllByRole('row')
          .map((row) => row.textContent),
        badge: within(tree()).getByRole('treeitem', { name: /README\.md/ }).textContent,
        dirty: within(tree()).getByRole('treeitem', { name: 'src' }).getAttribute('title'),
        label: within(viewer()).getByText('Modified'),
      }).toEqual({
        rows: ['@@ -1 +1 @@', '11 # Orders', '2+line 2'],
        badge: 'README.mdM',
        dirty: 'Holds changed files',
        label: expect.anything(),
      });
    });

    it('switches a changed file between its changes and the file itself', async () => {
      // Arrange
      const { user } = renderPage(changedClient());
      await user.click(await within(tree()).findByRole('treeitem', { name: /README\.md/ }));
      await within(viewer()).findByRole('table');

      // Act
      await user.click(within(viewer()).getByRole('radio', { name: 'File' }));
      const file = await within(viewer())
        .findByText('9 B', { exact: false })
        .catch(() => within(viewer()).findByText('16 B'));
      await user.click(within(viewer()).getByRole('radio', { name: 'Changes' }));

      // Assert
      expect({ file: Boolean(file), diff: await within(viewer()).findByRole('table') }).toEqual({
        file: true,
        diff: expect.anything(),
      });
    });

    it('shows a deleted file’s changes, without opening it', async () => {
      // Arrange
      const { user } = renderPage(changedClient());
      const changes = await screen.findByRole('region', { name: 'Changes' });

      // Act
      await user.click(within(changes).getByRole('button', { name: /old\.ts/ }));

      // Assert
      await within(viewer()).findByRole('table');
      expect({
        open: within(viewer()).queryByRole('button', { name: 'Open in its program' }),
        modes: within(viewer()).queryByRole('radio', { name: 'File' }),
      }).toEqual({ open: null, modes: null });
    });

    it('opens a changed picture as a picture', async () => {
      // Arrange
      const { user } = renderPage(changedClient());
      const changes = await screen.findByRole('region', { name: 'Changes' });

      // Act
      await user.click(within(changes).getByRole('button', { name: /logo\.png/ }));

      // Assert
      await waitFor(() => expect(viewer().querySelector('img')).not.toBeNull());
    });

    it('folds the list of changes', async () => {
      // Arrange
      const { user } = renderPage(changedClient());
      const changes = await screen.findByRole('region', { name: 'Changes' });

      // Act
      await user.click(within(changes).getByRole('button', { name: 'Changes · 3' }));

      // Assert
      expect(within(changes).queryByRole('list')).toBeNull();
      await user.click(within(changes).getByRole('button', { name: 'Changes · 3' }));
      expect(within(changes).getByRole('list')).toBeInTheDocument();
    });

    it.each([
      [
        'binary',
        { kind: 'binary' as const },
        'This file is not text, so its changes cannot be shown here.',
      ],
      [
        'too large',
        { kind: 'tooLarge' as const },
        'This change is too large to show here. Open the file in its program.',
      ],
      ['unchanged', { kind: 'none' as const }, 'This file has not changed since the last commit.'],
      [
        'the same lines',
        { kind: 'text' as const, before: 'a\r\n', after: 'a\n' },
        'This file has not changed since the last commit.',
      ],
    ])('says why a %s change shows no lines', async (_, diff, message) => {
      // Arrange
      const client = changedClient();
      client.diffs['floor:README.md'] = diff;
      const { user } = renderPage(client);

      // Act
      await user.click(await within(tree()).findByRole('treeitem', { name: /README\.md/ }));

      // Assert
      expect(await within(viewer()).findByText(message)).toBeInTheDocument();
    });

    it('gives up on a change too large to compare, and cuts a long one', async () => {
      // Arrange
      const client = changedClient();
      const lines = (count: number, mark = '') =>
        Array.from({ length: count }, (_, i) => `l${i}${mark}`).join('\n');
      client.diffs['floor:README.md'] = {
        kind: 'text',
        before: lines(2100),
        after: lines(2100, '!'),
      };
      const added = Array.from({ length: MAX_DIFF_LINES + 100 }, (_, i) => `n${i}`);
      const kept = lines(100).split('\n');
      client.diffs['floor:src/old.ts'] = {
        kind: 'text',
        before: kept.join('\n'),
        after: [...added, ...kept.map((line) => (line === 'l50' ? 'changed' : line))].join('\n'),
      };
      const { user } = renderPage(client);
      const changes = await screen.findByRole('region', { name: 'Changes' });

      // Act
      await user.click(within(changes).getByRole('button', { name: /README\.md/ }));
      const tooLarge = await within(viewer()).findByText(
        'This change is too large to show here. Open the file in its program.',
      );
      await user.click(within(changes).getByRole('button', { name: /old\.ts/ }));
      const cut = await within(viewer()).findByText(
        `Only the first ${MAX_DIFF_LINES} lines of the change are shown.`,
      );

      // Assert
      expect({
        tooLarge: Boolean(tooLarge),
        cut: Boolean(cut),
        rows: within(viewer()).getAllByRole('row').length,
      }).toEqual({ tooLarge: true, cut: true, rows: MAX_DIFF_LINES + 1 });
    });

    it('says when a change cannot be read', async () => {
      // Arrange
      const client = changedClient();
      delete client.diffs['floor:README.md'];
      const { user } = renderPage(client);

      // Act
      await user.click(await within(tree()).findByRole('treeitem', { name: /README\.md/ }));

      // Assert
      expect(await within(viewer()).findByText('This could not be read.')).toBeInTheDocument();
    });
  });

  describe('changing files', () => {
    const failing = () => Fail(new OfficeFailure({ name: 'FileExistsFailure', message: 'taken' }));
    const sent = (client: FakeOfficeClient) =>
      client.commands.filter((command) => command.name.startsWith('files.'));

    it('adds a file at the top of the workspace and opens it', async () => {
      // Arrange
      const client = aClient();
      client.contents['floor:todo.md'] = text('');
      const { user } = renderPage(client);
      await within(tree()).findByRole('treeitem', { name: 'README.md' });

      // Act
      await user.click(screen.getByRole('button', { name: 'New file' }));
      await user.type(
        within(tree()).getByRole('textbox', { name: 'Name of the new file' }),
        ' todo.md {Enter}',
      );

      // Assert
      await within(viewer()).findByText('todo.md');
      expect({
        sent: sent(client),
        field: within(tree()).queryByRole('textbox'),
      }).toEqual({
        sent: [
          {
            name: 'files.create',
            input: { floorId: 'floor-1', workspaceId: 'floor', path: 'todo.md', kind: 'file' },
          },
        ],
        field: null,
      });
    });

    it('adds a folder inside a closed folder, opening it first', async () => {
      // Arrange
      const client = aClient();
      const { user } = renderPage(client);
      await within(tree()).findByRole('treeitem', { name: 'src' });

      // Act
      await user.click(screen.getByRole('button', { name: 'New folder in src' }));
      await user.type(
        await within(tree()).findByRole('textbox', { name: 'Name of the new folder' }),
        'lib{Enter}',
      );

      // Assert
      expect({
        sent: sent(client),
        opened: within(tree()).getByRole('treeitem', { name: 'src' }).getAttribute('aria-expanded'),
        viewer: within(viewer()).getByText('Pick a file to see it here.'),
      }).toEqual({
        sent: [
          {
            name: 'files.create',
            input: { floorId: 'floor-1', workspaceId: 'floor', path: 'src/lib', kind: 'folder' },
          },
        ],
        opened: 'true',
        viewer: expect.anything(),
      });
    });

    it('adds a file inside an open folder, and in an empty one', async () => {
      // Arrange
      const client = aClient();
      const { user } = renderPage(client);
      await user.click(await within(tree()).findByRole('treeitem', { name: 'empty' }));
      await within(tree()).findByText('This folder is empty.');

      // Act
      await user.click(screen.getByRole('button', { name: 'New file in empty' }));
      const field = within(tree()).getByRole('textbox', { name: 'Name of the new file' });
      const still = within(tree()).getByText('This folder is empty.');
      await user.type(field, 'a.txt{Enter}');

      // Assert
      expect({ still: Boolean(still), sent: sent(client).map((command) => command.input) }).toEqual(
        {
          still: true,
          sent: [{ floorId: 'floor-1', workspaceId: 'floor', path: 'empty/a.txt', kind: 'file' }],
        },
      );
    });

    it('drops a name left empty, one left by Escape, and one left by moving away', async () => {
      // Arrange
      const client = aClient();
      const { user } = renderPage(client);
      await within(tree()).findByRole('treeitem', { name: 'README.md' });
      const field = () => within(tree()).getByRole('textbox');

      // Act
      await user.click(screen.getByRole('button', { name: 'New file' }));
      await user.type(field(), '   {Enter}');
      await user.click(screen.getByRole('button', { name: 'New folder' }));
      await user.type(field(), 'x{Escape}');
      await user.click(screen.getByRole('button', { name: 'New file' }));
      await user.type(field(), 'y');
      await user.click(viewer());

      // Assert
      expect({ sent: sent(client), field: within(tree()).queryByRole('textbox') }).toEqual({
        sent: [],
        field: null,
      });
    });

    it('keeps the name being typed while the user is in another window', async () => {
      // Arrange
      const { user } = renderPage();
      await within(tree()).findByRole('treeitem', { name: 'README.md' });
      await user.click(screen.getByRole('button', { name: 'New file' }));
      const field = within(tree()).getByRole('textbox');
      const away = vi.spyOn(document, 'hasFocus').mockReturnValue(false);

      // Act
      fireEvent.blur(field);
      away.mockRestore();

      // Assert
      expect(within(tree()).getByRole('textbox')).toBe(field);
    });

    it('keeps the tree as it was when a file cannot be added', async () => {
      // Arrange
      const client = aClient();
      client.commandResults['files.create'] = failing();
      const { user } = renderPage(client);
      await within(tree()).findByRole('treeitem', { name: 'README.md' });

      // Act
      await user.click(screen.getByRole('button', { name: 'New file' }));
      await user.type(within(tree()).getByRole('textbox'), 'README.md{Enter}');

      // Assert
      await waitFor(() => expect(sent(client)).toHaveLength(1));
      expect(within(viewer()).getByText('Pick a file to see it here.')).toBeInTheDocument();
    });

    it('renames a file in place, choosing its name without the extension, and shows it again under its new name', async () => {
      // Arrange
      const client = aClient();
      client.contents['floor:todo.txt'] = text('abc');
      const { user } = renderPage(client);
      await user.click(await within(tree()).findByRole('treeitem', { name: 'notes.txt' }));
      await within(viewer()).findByText('abc');

      // Act
      await user.click(screen.getByRole('button', { name: 'Rename notes.txt' }));
      const field = within(tree()).getByRole('textbox', { name: 'New name of notes.txt' });
      const chosen =
        field instanceof HTMLInputElement ? [field.selectionStart, field.selectionEnd] : [];
      await user.keyboard('todo{Enter}');

      // Assert
      await within(viewer()).findByText('todo.txt');
      expect({ chosen, sent: sent(client).map((command) => command.input) }).toEqual({
        chosen: [0, 5],
        sent: [{ floorId: 'floor-1', workspaceId: 'floor', path: 'notes.txt', to: 'todo.txt' }],
      });
    });

    it('renames an open folder and keeps it open, leaving a file elsewhere shown, and keeps a name left as it was', async () => {
      // Arrange
      const client = aClient();
      const { user } = renderPage(client);
      await user.click(await within(tree()).findByRole('treeitem', { name: 'src' }));
      await within(tree()).findByRole('treeitem', { name: 'app.ts' });
      await user.click(within(tree()).getByRole('treeitem', { name: 'README.md' }));
      client.listings['floor:code'] = { entries: [], truncated: false };

      // Act
      await user.click(screen.getByRole('button', { name: 'Rename README.md' }));
      await user.type(within(tree()).getByRole('textbox'), '{Enter}');
      await user.click(screen.getByRole('button', { name: 'Rename src' }));
      await user.clear(within(tree()).getByRole('textbox'));
      await user.type(within(tree()).getByRole('textbox'), 'code{Enter}');

      // Assert
      await waitFor(() => expect(sent(client)).toHaveLength(1));
      expect({
        sent: sent(client)[0]?.input,
        shown: await within(viewer()).findByText('README.md'),
      }).toEqual({
        sent: { floorId: 'floor-1', workspaceId: 'floor', path: 'src', to: 'code' },
        shown: expect.anything(),
      });
    });

    it('shows the file inside a renamed folder under its new path', async () => {
      // Arrange
      const client = aClient();
      client.contents['floor:lib/app.ts'] = text('export const a = 1;\n');
      const { user } = renderPage(client);
      await user.click(await within(tree()).findByRole('treeitem', { name: 'src' }));
      await user.click(await within(tree()).findByRole('treeitem', { name: 'app.ts' }));
      await within(viewer()).findByText('src/app.ts');

      // Act
      await user.click(screen.getByRole('button', { name: 'Rename src' }));
      await user.clear(within(tree()).getByRole('textbox'));
      await user.type(within(tree()).getByRole('textbox'), 'lib{Enter}');
      await within(viewer()).findByText('lib/app.ts');

      // Assert
      expect(sent(client).map((command) => command.input)).toEqual([
        { floorId: 'floor-1', workspaceId: 'floor', path: 'src', to: 'lib' },
      ]);
    });

    it('keeps the name when a rename fails', async () => {
      // Arrange
      const client = aClient();
      client.commandResults['files.rename'] = failing();
      const { user } = renderPage(client);
      await within(tree()).findByRole('treeitem', { name: 'notes.txt' });

      // Act
      await user.click(screen.getByRole('button', { name: 'Rename notes.txt' }));
      await user.type(within(tree()).getByRole('textbox'), 'b{Enter}');

      // Assert
      await waitFor(() => expect(sent(client)).toHaveLength(1));
      expect(within(tree()).getByRole('treeitem', { name: 'notes.txt' })).toBeInTheDocument();
    });

    it('deletes a folder after asking, closing the file shown from inside it', async () => {
      // Arrange
      const client = aClient();
      const { user } = renderPage(client);
      await user.click(await within(tree()).findByRole('treeitem', { name: 'src' }));
      await user.click(await within(tree()).findByRole('treeitem', { name: 'app.ts' }));
      await within(viewer()).findByText('src/app.ts');

      // Act
      await user.click(screen.getByRole('button', { name: 'Delete src' }));
      const dialog = screen.getByRole('dialog', { name: 'Delete src?' });
      const warning = within(dialog).getByText(/The folder and everything in it go for good/);
      await user.click(within(dialog).getByRole('button', { name: 'Delete' }));

      // Assert
      await within(viewer()).findByText('Pick a file to see it here.');
      expect({
        warning: Boolean(warning),
        sent: sent(client).map((command) => command.input),
      }).toEqual({
        warning: true,
        sent: [{ floorId: 'floor-1', workspaceId: 'floor', path: 'src' }],
      });
    });

    it('deletes the file shown from the viewer, and leaves another file shown when it deletes one elsewhere', async () => {
      // Arrange
      const client = aClient();
      const { user } = renderPage(client);
      await user.click(await within(tree()).findByRole('treeitem', { name: 'notes.txt' }));
      await within(viewer()).findByText('abc');

      // Act
      await user.click(within(tree()).getByRole('button', { name: 'Delete README.md' }));
      await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
      await waitFor(() => expect(sent(client)).toHaveLength(1));
      const kept = within(viewer()).getByText('notes.txt');
      await user.click(within(viewer()).getByRole('button', { name: 'Delete notes.txt' }));
      const asked = within(screen.getByRole('dialog', { name: 'Delete notes.txt?' })).getByText(
        /The file goes for good/,
      );
      await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));

      // Assert
      await within(viewer()).findByText('Pick a file to see it here.');
      expect({
        kept: Boolean(kept),
        asked: Boolean(asked),
        sent: sent(client).map((command) => command.input),
      }).toEqual({
        kept: true,
        asked: true,
        sent: [
          { floorId: 'floor-1', workspaceId: 'floor', path: 'README.md' },
          { floorId: 'floor-1', workspaceId: 'floor', path: 'notes.txt' },
        ],
      });
    });

    it('deletes nothing when the user cancels, closes the question, or the delete fails', async () => {
      // Arrange
      const client = aClient();
      client.commandResults['files.remove'] = failing();
      const { user } = renderPage(client);
      await user.click(await within(tree()).findByRole('treeitem', { name: 'notes.txt' }));
      await within(viewer()).findByText('abc');

      // Act
      await user.click(within(viewer()).getByRole('button', { name: 'Delete notes.txt' }));
      await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
      await user.click(within(viewer()).getByRole('button', { name: 'Delete notes.txt' }));
      await user.keyboard('{Escape}');
      await user.click(within(viewer()).getByRole('button', { name: 'Delete notes.txt' }));
      await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));

      // Assert
      await waitFor(() => expect(sent(client)).toHaveLength(1));
      expect(within(viewer()).getByText('abc')).toBeInTheDocument();
    });

    it('edits a file, says when it has unsaved changes, and saves it', async () => {
      // Arrange
      const client = aClient();
      const { user } = renderPage(client);
      await user.click(await within(tree()).findByRole('treeitem', { name: 'notes.txt' }));
      await within(viewer()).findByText('abc');

      // Act
      await user.click(within(viewer()).getByRole('button', { name: 'Edit notes.txt' }));
      const editor = within(viewer()).getByRole('textbox', { name: 'Text of notes.txt' });
      const clean = within(viewer()).queryByText('Unsaved changes');
      await user.type(editor, 'd');
      const unsaved = within(viewer()).getByText('Unsaved changes');
      client.contents['floor:notes.txt'] = text('abcd');
      await user.click(within(viewer()).getByRole('button', { name: 'Save' }));

      // Assert
      await within(viewer()).findByText('abcd');
      expect({
        clean,
        unsaved: Boolean(unsaved),
        editor: within(viewer()).queryByRole('textbox'),
        sent: sent(client).map((command) => command.input),
      }).toEqual({
        clean: null,
        unsaved: true,
        editor: null,
        sent: [{ floorId: 'floor-1', workspaceId: 'floor', path: 'notes.txt', text: 'abcd' }],
      });
    });

    it('keeps the edit when it cannot be saved, and drops it on Cancel', async () => {
      // Arrange
      const client = aClient();
      client.commandResults['files.write'] = failing();
      client.heldCommands.add('files.write');
      const { user } = renderPage(client);
      await user.click(await within(tree()).findByRole('treeitem', { name: 'notes.txt' }));
      await user.click(await within(viewer()).findByRole('button', { name: 'Edit notes.txt' }));
      await user.type(within(viewer()).getByRole('textbox'), 'x');

      // Act
      await user.click(within(viewer()).getByRole('button', { name: 'Save' }));
      const busy = within(viewer()).getByRole('button', { name: 'Save' }).hasAttribute('disabled');
      await act(async () => client.releaseCommands());
      const kept = within(viewer()).getByRole('textbox');
      const value = kept instanceof HTMLTextAreaElement ? kept.value : '';
      await user.click(within(viewer()).getByRole('button', { name: 'Cancel' }));

      // Assert
      expect({ busy, value, text: within(viewer()).getByText('abc') }).toEqual({
        busy: true,
        value: 'abcx',
        text: expect.anything(),
      });
    });

    it('edits a web page from its source', async () => {
      // Arrange
      const client = aClient();
      client.listings['floor:'] = {
        entries: [{ name: 'index.html', path: 'index.html', kind: 'file', size: 5 }],
        truncated: false,
      };
      client.contents['floor:index.html'] = text('<p>hi');
      const { user } = renderPage(client);
      await user.click(await within(tree()).findByRole('treeitem', { name: 'index.html' }));
      const noEdit = within(viewer()).queryByRole('button', { name: 'Edit index.html' });

      // Act
      await user.click(within(viewer()).getByRole('radio', { name: 'Source' }));
      await user.click(await within(viewer()).findByRole('button', { name: 'Edit index.html' }));

      // Assert
      const editor = within(viewer()).getByRole('textbox', { name: 'Text of index.html' });
      expect({ noEdit, value: editor instanceof HTMLTextAreaElement ? editor.value : '' }).toEqual({
        noEdit: null,
        value: '<p>hi',
      });
    });

    it('speaks Portuguese', async () => {
      // Arrange
      const { user } = renderPage();
      await within(tree()).findByRole('treeitem', { name: 'src' });
      act(() => {
        void i18n.changeLanguage('pt-PT');
      });

      // Act
      await user.click(screen.getByRole('button', { name: 'Nova pasta em src' }));

      // Assert
      expect(
        await screen.findByRole('textbox', { name: 'Nome da nova pasta' }),
      ).toBeInTheDocument();
    });

    it('explains what the files page is for', async () => {
      // Arrange
      const { user } = renderPage();

      // Act
      await user.click(screen.getByRole('button', { name: 'About Files' }));

      // Assert
      expect(
        await screen.findByText(/Add, rename, edit and delete files and folders here/),
      ).toBeInTheDocument();
    });
  });

  describe('committing', () => {
    const gitFloor = () => aSnapshot({ floors: [aFloor({ git: {} })] });
    const changedClient = () => {
      const client = aClient();
      client.changes = {
        floor: [
          { path: 'README.md', change: 'modified' },
          { path: 'b.ts', change: 'renamed', from: 'a.ts' },
        ],
      };
      return client;
    };
    const renderGit = (client = changedClient()) =>
      renderWithOffice(<FilesPage />, {
        client,
        snapshot: gitFloor(),
        route: '/floors/floor-1/files',
        path: '/floors/:floorId/files',
      });
    const panel = () => screen.findByRole('region', { name: 'Changes' });
    const commitCalls = (client: FakeOfficeClient) =>
      client.commands.filter((command) => command.name === 'files.commit');

    it('ticks every change at first, and keeps the button off without a message or a tick', async () => {
      // Arrange
      const { user } = renderGit();
      const changes = await panel();
      const button = () => within(changes).getByRole('button', { name: 'Commit (2)' });
      const ticks = () =>
        within(changes)
          .getAllByRole('checkbox')
          .map((box) => (box instanceof HTMLInputElement ? box.checked : undefined));

      // Act
      const start = { ticks: ticks(), off: button().hasAttribute('disabled') };
      await user.type(within(changes).getByRole('textbox', { name: 'Commit message' }), 'Docs');
      const typed = button().hasAttribute('disabled');
      await user.click(within(changes).getByRole('checkbox', { name: 'All changes' }));
      const none = {
        ticks: ticks(),
        off: within(changes).getByRole('button', { name: 'Commit (0)' }).hasAttribute('disabled'),
      };
      await user.click(within(changes).getByRole('checkbox', { name: 'All changes' }));
      await user.click(within(changes).getByRole('checkbox', { name: 'b.ts' }));
      await user.click(within(changes).getByRole('checkbox', { name: 'b.ts' }));
      await user.click(within(changes).getByRole('checkbox', { name: 'README.md' }));

      // Assert
      expect({ start, typed, none, one: ticks() }).toEqual({
        start: { ticks: [true, true, true], off: true },
        typed: false,
        none: { ticks: [false, false, false], off: true },
        one: [false, false, true],
      });
    });

    it('commits the ticked paths with the message, shows the hash and reads the changes again', async () => {
      // Arrange
      const client = changedClient();
      client.commandResults['files.commit'] = Ok('abc1234');
      const { user } = renderGit(client);
      const changes = await panel();
      await user.click(within(changes).getByRole('checkbox', { name: 'b.ts' }));
      await user.type(within(changes).getByRole('textbox', { name: 'Commit message' }), 'Docs');
      client.changes = { floor: [{ path: 'b.ts', change: 'renamed', from: 'a.ts' }] };

      // Act
      await user.click(within(changes).getByRole('button', { name: 'Commit (1)' }));

      // Assert
      expect(
        await within(changes).findByText('Committed as abc1234. Nothing was pushed.'),
      ).toBeInTheDocument();
      const box = within(changes).getByRole('textbox', { name: 'Commit message' });
      expect({
        sent: commitCalls(client).map((command) => command.input),
        message: box instanceof HTMLTextAreaElement ? box.value : undefined,
        rows: await within(changes).findByRole('button', { name: /b\.ts/ }),
      }).toEqual({
        sent: [{ floorId: 'floor-1', workspaceId: 'floor', paths: ['README.md'], message: 'Docs' }],
        message: '',
        rows: expect.anything(),
      });
      await waitFor(() =>
        expect(within(changes).queryByRole('button', { name: /README/ })).toBeNull(),
      );
    });

    it('keeps the message when the office refuses the commit', async () => {
      // Arrange
      const client = changedClient();
      client.commandResults['files.commit'] = Fail(
        new OfficeFailure({ name: 'WorkspaceFailure', message: 'hook said no' }),
      );
      const { user } = renderGit(client);
      const changes = await panel();
      await user.type(within(changes).getByRole('textbox', { name: 'Commit message' }), 'Docs');

      // Act
      await user.click(within(changes).getByRole('button', { name: 'Commit (2)' }));

      // Assert
      await waitFor(() => expect(commitCalls(client)).toHaveLength(1));
      const box = await within(changes).findByRole('textbox', { name: 'Commit message' });
      await waitFor(() => expect(box).not.toBeDisabled());
      expect({
        message: box instanceof HTMLTextAreaElement ? box.value : undefined,
        done: within(changes).queryByRole('status'),
      }).toEqual({ message: 'Docs', done: null });
    });

    it('says it is committing while the office works', async () => {
      // Arrange
      const client = changedClient();
      client.heldCommands.add('files.commit');
      const { user } = renderGit(client);
      const changes = await panel();
      await user.type(within(changes).getByRole('textbox', { name: 'Commit message' }), 'Docs');

      // Act
      await user.click(within(changes).getByRole('button', { name: 'Commit (2)' }));

      // Assert
      expect(await within(changes).findByRole('button', { name: 'Committing…' })).toBeDisabled();
      await act(async () => client.releaseCommands());
    });

    it('offers no commit in a copy’s workspace or on a floor without git', async () => {
      // Arrange
      const copy = changedClient();
      copy.workspaceList = [
        ...copy.workspaceList,
        { id: 'task-3', kind: 'copy', name: 'Notes', path: '/office/copies/task-3/files' },
      ];
      copy.changes['task-3'] = [{ path: 'a.md', change: 'added' }];
      copy.listings['task-3:'] = { entries: [], truncated: false };

      // Act
      const plain = renderPage(changedClient());
      const plainChanges = await panel();
      const noGit = within(plainChanges).queryByRole('textbox');
      plain.unmount();
      renderWithOffice(<FilesPage />, {
        client: copy,
        snapshot: gitFloor(),
        route: '/floors/floor-1/files?workspace=task-3',
        path: '/floors/:floorId/files',
      });
      const copied = await panel();
      await within(copied).findByRole('button', { name: /a\.md/ });

      // Assert
      expect({
        noGit,
        copy: within(copied).queryByRole('textbox'),
        ticks: within(copied).queryAllByRole('checkbox'),
      }).toEqual({
        noGit: null,
        copy: null,
        ticks: [],
      });
    });

    it('commits in a task’s worktree, even on a floor without git', async () => {
      // Arrange
      const client = changedClient();
      client.workspaceList = [
        ...client.workspaceList,
        { id: 'task-1', kind: 'worktree', name: 'Fix', path: '/w/ada', branch: 'office/ada' },
      ];
      client.listings['task-1:'] = { entries: [], truncated: false };
      client.changes['task-1'] = [{ path: 'a.md', change: 'added' }];
      renderWithOffice(<FilesPage />, {
        client,
        route: '/floors/floor-1/files?workspace=task-1',
        path: '/floors/:floorId/files',
      });

      // Act
      const changes = await panel();

      // Assert
      expect(
        await within(changes).findByRole('textbox', { name: 'Commit message' }),
      ).toBeInTheDocument();
    });

    it('speaks Portuguese', async () => {
      // Arrange
      renderGit();
      const changes = await panel();
      act(() => {
        void i18n.changeLanguage('pt-PT');
      });

      // Assert
      expect(
        await within(changes).findByRole('textbox', { name: 'Mensagem do commit' }),
      ).toBeInTheDocument();
      expect(within(changes).getByRole('button', { name: 'Fazer commit (2)' })).toBeInTheDocument();
    });
  });

  describe('workspaces', () => {
    it('picks a task’s worktree, and goes back to the floor’s folder', async () => {
      // Arrange
      const client = aClient();
      client.workspaceList = [
        ...client.workspaceList,
        {
          id: 'task-1',
          kind: 'worktree',
          name: 'Fix the bug',
          path: '/work/orders-api.worktrees/ada',
          branch: 'office/ada',
        },
        { id: 'task-2', kind: 'worktree', name: 'Add docs', path: '/work/orders-api.worktrees/bo' },
        { id: 'task-3', kind: 'copy', name: 'Notes', path: '/office/copies/task-3/files' },
      ];
      client.listings['task-1:'] = { entries: [], truncated: false };
      client.changes['task-1'] = [];
      const { user } = renderPage(client);
      const picker = await screen.findByRole('combobox', { name: 'Workspace' });

      // Act
      await user.selectOptions(picker, 'task-1');
      const worktree = locationSpy.current;
      const root = await screen.findByText('/work/orders-api.worktrees/ada');
      await user.selectOptions(picker, 'floor');

      // Assert
      expect({
        worktree,
        options: within(picker)
          .getAllByRole('option')
          .map((option) => option.textContent),
        root: Boolean(root),
        back: locationSpy.current,
      }).toEqual({
        worktree: '/floors/floor-1/files?workspace=task-1',
        options: [
          'orders-api: the floor’s folder',
          'Fix the bug: worktree on office/ada',
          'Add docs: worktree on /work/orders-api.worktrees/bo',
          'Notes: own copy',
        ],
        root: true,
        back: '/floors/floor-1/files',
      });
    });

    it('shows the floor’s folder when its workspaces cannot be read', async () => {
      // Arrange
      const client = aClient();
      client.changes = {};

      // Act
      renderWithOffice(<FilesPage />, {
        client,
        snapshot: aSnapshot({ floors: [aFloor({ id: 'floor-2' })] }),
        route: '/floors/floor-2/files',
        path: '/floors/:floorId/files',
      });

      // Assert
      expect(await screen.findByText('/work/orders-api')).toBeInTheDocument();
      expect(screen.queryByRole('combobox')).toBeNull();
    });
  });
});
