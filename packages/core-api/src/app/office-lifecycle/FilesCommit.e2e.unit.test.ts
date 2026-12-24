import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { OfficeTesting, valueIn } from '../../../test/OfficeTesting';
import { GitCommand } from '../../adapters/git-command/GitCommand';

const created = z.object({ id: z.string() });
const workspaces = z.array(z.object({ id: z.string(), kind: z.string() }));
const changes = z.array(z.object({ path: z.string() }));
const committed = z.string();

async function git(folder: string, ...args: string[]): Promise<string> {
  const [output, failure] = await new GitCommand().run(folder, args);
  if (failure) throw new Error(failure.message);
  return output;
}

describe('Committing files from the Files view (end to end over the office’s HTTP API)', () => {
  let office: OfficeTesting;

  beforeEach(async () => {
    office = await OfficeTesting.create();
  });

  afterEach(async () => {
    await office.dispose();
  });

  /** A floor on a git repository with one commit; `git` false leaves the folder a plain one. */
  async function floor(withGit = true) {
    if (withGit) {
      await git(office.project, 'init', '-q', '-b', 'main');
      await git(office.project, 'config', 'user.email', 'office@example.com');
      await git(office.project, 'config', 'user.name', 'Office');
      await git(office.project, 'config', 'commit.gpgsign', 'false');
      await writeFile(join(office.project, 'README.md'), '# Orders\n');
      await git(office.project, 'add', '.');
      await git(office.project, 'commit', '-q', '-m', 'First');
    }
    await office.start();
    const opened = valueIn(await office.run('floors.open', { path: office.project }), created);
    const list = workspaces.parse(await office.read(`/api/floors/${opened.id}/workspaces`));
    const own = list.find((one) => one.kind === 'floor');
    if (!own) throw new Error('no floor workspace');
    return { floorId: opened.id, workspaceId: own.id };
  }

  const changed = async (floorId: string, workspaceId: string) =>
    changes
      .parse(await office.read(`/api/floors/${floorId}/workspaces/${workspaceId}/changes`))
      .map((one) => one.path)
      .sort();

  it('commits only the chosen files, leaves the others changed and lists the commit in the log', async () => {
    // Arrange
    const { floorId, workspaceId } = await floor();
    await writeFile(join(office.project, 'a.txt'), 'a\n');
    await writeFile(join(office.project, 'b.txt'), 'b\n');
    await writeFile(join(office.project, 'README.md'), '# Orders, changed\n');
    await git(office.project, 'add', 'README.md');

    // Act
    const result = valueIn(
      await office.run('files.commit', {
        floorId,
        workspaceId,
        paths: ['a.txt'],
        message: '  Add a  ',
      }),
      committed,
    );

    // Assert
    expect({
      hashIsHead: (await git(office.project, 'rev-parse', '--short', 'HEAD'))
        .trim()
        .startsWith(result),
      subject: (await git(office.project, 'log', '-1', '--format=%s')).trim(),
      files: (await git(office.project, 'show', '--name-only', '--format=', 'HEAD')).trim(),
      stillStaged: (await git(office.project, 'diff', '--cached', '--name-only')).trim(),
      listed: await changed(floorId, workspaceId),
    }).toEqual({
      hashIsHead: true,
      subject: 'Add a',
      files: 'a.txt',
      stillStaged: 'README.md',
      listed: ['README.md', 'b.txt'],
    });
  });

  it.each([
    ['a blank message', { paths: ['a.txt'], message: '   ' }],
    ['no paths', { paths: [], message: 'x' }],
  ])('refuses %s at the boundary and commits nothing', async (_name, body) => {
    // Arrange
    const { floorId, workspaceId } = await floor();
    await writeFile(join(office.project, 'a.txt'), 'a\n');
    const before = await git(office.project, 'rev-parse', 'HEAD');

    // Act
    const response = await office.run('files.commit', { floorId, workspaceId, ...body });

    // Assert
    expect({
      ok: response.ok,
      head: await git(office.project, 'rev-parse', 'HEAD'),
    }).toEqual({ ok: false, head: before });
  });

  it.each([
    ['a path that is not a change', 'README.md'],
    ['a path inside .git', '.git/config'],
    ['a path that climbs out of the folder', '../outside.txt'],
  ])('refuses %s and commits nothing', async (_name, path) => {
    // Arrange
    const { floorId, workspaceId } = await floor();
    await writeFile(join(office.project, 'a.txt'), 'a\n');
    const before = await git(office.project, 'rev-parse', 'HEAD');

    // Act
    const refused = await office.run('files.commit', {
      floorId,
      workspaceId,
      paths: ['a.txt', path],
      message: 'Nope',
    });

    // Assert
    expect({
      ok: JSON.stringify(refused).includes('"ok":true'),
      head: await git(office.project, 'rev-parse', 'HEAD'),
      listed: await changed(floorId, workspaceId),
    }).toEqual({ ok: false, head: before, listed: ['a.txt'] });
  });

  it('refuses an unknown workspace', async () => {
    // Arrange
    const { floorId } = await floor();
    await writeFile(join(office.project, 'a.txt'), 'a\n');

    // Act
    const refused = await office.run('files.commit', {
      floorId,
      workspaceId: 'nobody',
      paths: ['a.txt'],
      message: 'Nope',
    });

    // Assert
    expect(JSON.stringify(refused).includes('"ok":true')).toBe(false);
  });
});
