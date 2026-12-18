import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { TestModels } from '../../../test/TestModels';
import { SkillSourceFailure } from '../../domain/models/SkillSourceFailure';

import { GitCommand } from '../git-command/GitCommand';
import { WebSkillSources } from './WebSkillSources';

const models = new TestModels();

type Setup = {
  readonly fetchPage?: (url: string, init: RequestInit) => Promise<Response>;
  readonly program?: string;
  readonly portOpen?: (host: string, port: number) => Promise<boolean>;
  readonly portTimeoutMs?: number;
};

class ProgramGit extends GitCommand {
  constructor(protected override readonly program: string) {
    super();
  }
}

/** The sources with pages, git or ssh hosts of the test's own. */
class SourcesWith extends WebSkillSources {
  protected override readonly portTimeoutMs: number;

  constructor(private readonly setup: Setup = {}) {
    super(new ProgramGit(setup.program ?? 'git'), models.repositorySkills);
    this.portTimeoutMs = setup.portTimeoutMs ?? 3_000;
  }

  isPortOpen(host: string, port: number): Promise<boolean> {
    return this.portOpen(host, port);
  }

  protected override fetchPage(url: string, init: RequestInit): Promise<Response> {
    return this.setup.fetchPage ? this.setup.fetchPage(url, init) : super.fetchPage(url, init);
  }

  protected override portOpen(host: string, port: number): Promise<boolean> {
    return this.setup.portOpen ? this.setup.portOpen(host, port) : super.portOpen(host, port);
  }
}

const run = promisify(execFile);
const head = async (folder: string) =>
  (await run('git', ['rev-parse', 'HEAD'], { cwd: folder })).stdout.trim();

let parent: string;

beforeEach(async () => {
  parent = await mkdtemp(join(tmpdir(), 'cubo-sources-'));
});

afterEach(async () => {
  await rm(parent, { recursive: true, force: true });
});

async function git(folder: string, ...args: string[]) {
  await run('git', args, { cwd: folder });
}

/** A repository with a skill at its top, one in a folder with a script beside it, and other files. */
async function repository(): Promise<string> {
  const folder = join(parent, 'origin');
  await mkdir(join(folder, 'skills', 'lint', 'scripts'), { recursive: true });
  await writeFile(join(folder, 'SKILL.md'), '---\nname: top\ndescription: At the top\n---\n');
  await writeFile(
    join(folder, 'skills', 'lint', 'SKILL.md'),
    '---\nname: lint\ndescription: Lints\n---\n',
  );
  await writeFile(join(folder, 'skills', 'lint', 'scripts', 'run.sh'), 'echo lint\n');
  await writeFile(join(folder, 'README.md'), '# Skills\n');
  await mkdir(join(folder, 'agents', 'reviewer'), { recursive: true });
  await writeFile(join(folder, 'agents', 'reviewer', 'AGENT.md'), '---\ntitle: Reviewer\n---\n');
  await git(folder, 'init', '-q', '-b', 'main');
  await git(folder, 'config', 'user.email', 'office@example.com');
  await git(folder, 'config', 'user.name', 'Office');
  await git(folder, 'config', 'commit.gpgsign', 'false');
  await git(folder, 'add', '.');
  await git(folder, 'commit', '-q', '-m', 'First');
  return folder;
}

const answer =
  (body: string, status = 200) =>
  async () =>
    new Response(body, { status });

describe('WebSkillSources', () => {
  describe('page', () => {
    it('reads a page over the network by default', async () => {
      // Arrange
      const server = createHttpServer((_, response) => response.end('<p>skills</p>'));
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;

      // Act
      const [html] = await new WebSkillSources(new GitCommand(), models.repositorySkills).page(
        `http://127.0.0.1:${port}/`,
      );
      await new Promise<void>((resolve) => server.close(() => resolve()));

      // Assert
      expect(html).toBe('<p>skills</p>');
    });

    it("reads a page's HTML", async () => {
      // Act
      const [html] = await new SourcesWith({ fetchPage: answer('<a href="/a/b/c">') }).page(
        'https://skills.example/',
      );

      // Assert
      expect(html).toBe('<a href="/a/b/c">');
    });

    it.each([
      ['an error status', answer('gone', 404)],
      ['a page too big to read', answer('x'.repeat(5_000_001))],
      [
        'a network failure',
        async () => {
          throw new Error('offline');
        },
      ],
      [
        'a failure that is not an error',
        async () => {
          throw 'offline';
        },
      ],
    ])('reports %s', async (_, fetchPage) => {
      // Act
      const [, failure] = await new SourcesWith({ fetchPage }).page('https://skills.example/');

      // Assert
      expect(failure).toBeInstanceOf(SkillSourceFailure);
    });
  });

  describe('repository', () => {
    it("reads every AGENT.md and SKILL.md, and counts the other files of each skill's folder", async () => {
      // Arrange
      const origin = await repository();

      // Act
      const [files] = await new WebSkillSources(
        new GitCommand(),
        models.repositorySkills,
      ).repository(origin);

      // Assert
      expect(files).toEqual([
        { path: 'agents/reviewer/AGENT.md', text: '---\ntitle: Reviewer\n---\n', files: 0 },
        { path: 'SKILL.md', text: '---\nname: top\ndescription: At the top\n---\n', files: 0 },
        {
          path: 'skills/lint/SKILL.md',
          text: '---\nname: lint\ndescription: Lints\n---\n',
          files: 1,
        },
      ]);
    });

    it('reports a repository it cannot clone', async () => {
      // Act
      const [, failure] = await new WebSkillSources(
        new GitCommand(),
        models.repositorySkills,
      ).repository(join(parent, 'missing'));

      // Assert
      expect(failure).toBeInstanceOf(SkillSourceFailure);
    });

    it.each([
      ['ls-tree', 'SKILL.md'],
      ['show', 'SKILL.md'],
      ['show', 'AGENT.md'],
    ])('reports git failing at %s, reading %s', async (command, manifest) => {
      // Arrange
      const fake = join(parent, 'fake-git');
      await writeFile(
        fake,
        `#!/bin/sh\nif [ "$1" = "clone" ]; then mkdir -p "$9"; exit 0; fi\nif [ "$1" = "${command}" ]; then exit 1; fi\nprintf '${manifest}\\0lint/run.sh\\0'\n`,
        { mode: 0o755 },
      );
      const sources = new SourcesWith({ program: fake });

      // Act
      const [, failure] = await sources.repository('https://git.example/team/skills');
      const [, folder] = await sources.skillFolder('https://git.example/team/skills', 'lint');

      // Assert
      expect([failure, folder].map((one) => one instanceof SkillSourceFailure)).toEqual([
        true,
        true,
      ]);
    });
  });

  describe('skillFolder', () => {
    it("reads the other files of a skill's folder, by their path in it", async () => {
      // Arrange
      const origin = await repository();

      // Act
      const [files] = await new WebSkillSources(
        new GitCommand(),
        models.repositorySkills,
      ).skillFolder(origin, 'skills/lint');

      // Assert
      expect(files).toEqual([{ path: 'scripts/run.sh', text: 'echo lint\n' }]);
    });

    it('reports a repository it cannot clone', async () => {
      // Act
      const [, failure] = await new WebSkillSources(
        new GitCommand(),
        models.repositorySkills,
      ).skillFolder(join(parent, 'missing'), 'skills/lint');

      // Assert
      expect(failure).toBeInstanceOf(SkillSourceFailure);
    });
  });

  describe('snapshot', () => {
    it('reads every skill with its folder and every agent type, at the default branch over https', async () => {
      // Arrange
      const origin = await repository();

      // Act
      const [snapshot] = await new WebSkillSources(
        new GitCommand(),
        models.repositorySkills,
      ).snapshot(origin);

      // Assert
      expect(snapshot).toEqual({
        route: 'https',
        commit: await head(origin),
        skills: [
          { path: 'SKILL.md', text: '---\nname: top\ndescription: At the top\n---\n', files: [] },
          {
            path: 'skills/lint/SKILL.md',
            text: '---\nname: lint\ndescription: Lints\n---\n',
            files: [{ path: 'scripts/run.sh', text: 'echo lint\n' }],
          },
        ],
        agentTypes: [{ path: 'agents/reviewer/AGENT.md', text: '---\ntitle: Reviewer\n---\n' }],
      });
    });

    it('reads a repository pinned to a tag or a commit, and refuses a commit it does not have', async () => {
      // Arrange
      const origin = await repository();
      const first = await head(origin);
      await git(origin, 'tag', 'v1');
      await writeFile(
        join(origin, 'skills', 'lint', 'SKILL.md'),
        '---\nname: lint\ndescription: Lints more\n---\n',
      );
      await git(origin, 'commit', '-q', '-am', 'Second');
      const sources = new WebSkillSources(new GitCommand(), models.repositorySkills);

      // Act
      const [tagged] = await sources.snapshot(origin, 'v1');
      const [committed] = await sources.snapshot(`file://${origin}`, first);
      const [, missing] = await sources.snapshot(`file://${origin}`, 'deadbeefdeadbeef');

      // Assert
      expect({
        tagged: [tagged?.commit, tagged?.skills[1]?.text],
        committed: [committed?.commit, committed?.skills[1]?.text],
        missing,
      }).toEqual({
        tagged: [first, '---\nname: lint\ndescription: Lints\n---\n'],
        committed: [first, '---\nname: lint\ndescription: Lints\n---\n'],
        missing: new SkillSourceFailure(`file://${origin} has no commit deadbeefdeadbeef.`),
      });
    });

    it('reports a repository it cannot clone that has no web address', async () => {
      // Act
      const [, failure] = await new WebSkillSources(
        new GitCommand(),
        models.repositorySkills,
      ).snapshot(join(parent, 'missing'));

      // Assert
      expect(failure).toBeInstanceOf(SkillSourceFailure);
    });

    /** A git that refuses https clones and clones `origin` for an ssh address, writing how ssh was set up. */
    async function sshOnlyGit(origin: string) {
      const fake = join(parent, 'ssh-git');
      await writeFile(
        fake,
        [
          '#!/bin/sh',
          'if [ "$1" = "clone" ]; then',
          '  for a; do prev="$last"; last="$a"; done',
          `  case "$prev" in git@git.example:team/skills.git) echo "$GIT_SSH_COMMAND" > "${parent}/ssh.log"; exec git clone --quiet "${origin}" "$last";; esac`,
          '  echo "https refused" >&2; exit 128',
          'fi',
          'exec git "$@"',
          '',
        ].join('\n'),
        { mode: 0o755 },
      );
      return fake;
    }

    it('falls back to ssh when https fails and the host takes ssh connections', async () => {
      // Arrange
      const origin = await repository();
      const asked: [string, number][] = [];
      const sources = new SourcesWith({
        program: await sshOnlyGit(origin),
        portOpen: async (host, port) => {
          asked.push([host, port]);
          return true;
        },
      });

      // Act
      const [snapshot] = await sources.snapshot('https://git.example/team/skills');

      // Assert
      expect({
        route: snapshot?.route,
        asked,
        skills: snapshot?.skills.length,
        ssh: (await readFile(join(parent, 'ssh.log'), 'utf8')).trim(),
      }).toEqual({
        route: 'ssh',
        asked: [['git.example', 22]],
        skills: 2,
        ssh: 'ssh -o BatchMode=yes -o ConnectTimeout=10',
      });
    });

    it('reports a repository neither route reaches', async () => {
      // Arrange
      const fake = await sshOnlyGit(join(parent, 'missing'));
      const closed = new SourcesWith({ program: fake, portOpen: async () => false });
      const open = new SourcesWith({ program: fake, portOpen: async () => true });

      // Act
      const [, noSsh] = await closed.snapshot('https://git.example/team/skills');
      const [, sshFails] = await open.snapshot('https://git.example/team/skills');

      // Assert
      expect([noSsh?.message.includes('no ssh'), sshFails?.message.includes('Over ssh')]).toEqual([
        true,
        true,
      ]);
    });

    it.each([
      ['ls-tree', ''],
      ['show', 'a/SKILL.md'],
      ['show', 'a/run.sh'],
      ['show', 'AGENT.md'],
    ])('reports git failing at %s %s', async (command, path) => {
      // Arrange
      const fake = join(parent, 'fake-git');
      await writeFile(
        fake,
        [
          '#!/bin/sh',
          'case "$1" in',
          '  clone) for a; do dest="$a"; done; mkdir -p "$dest"; exit 0;;',
          '  rev-parse) echo abc1234; exit 0;;',
          `  ls-tree) [ "${command}" = "ls-tree" ] && exit 1; printf 'a/SKILL.md\\0a/run.sh\\0AGENT.md\\0'; exit 0;;`,
          `  show) [ "$2" = "abc1234:${path}" ] && exit 1; echo text; exit 0;;`,
          'esac',
          '',
        ].join('\n'),
        { mode: 0o755 },
      );

      // Act
      const [, failure] = await new SourcesWith({ program: fake }).snapshot(
        'https://git.example/team/skills',
      );

      // Assert
      expect(failure).toBeInstanceOf(SkillSourceFailure);
    });
  });

  describe('portOpen', () => {
    it('says whether a host takes connections on a port', async () => {
      // Arrange
      const server = createServer((socket) => socket.end());
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;

      // Act
      const open = await new SourcesWith().isPortOpen('127.0.0.1', port);
      await new Promise<void>((resolve) => server.close(() => resolve()));
      const closed = await new SourcesWith({ portTimeoutMs: 500 }).isPortOpen('127.0.0.1', port);

      // Assert
      expect([open, closed]).toEqual([true, false]);
    });
  });

  it.each([
    ['https://git.example/team/skills', 'git@git.example:team/skills.git'],
    ['https://git.example/team/skills.git/', 'git@git.example:team/skills.git'],
  ])('gives %s the ssh address %s', (url, ssh) => {
    // Act
    const address = new WebSkillSources(new GitCommand(), models.repositorySkills).sshAddress(
      new URL(url),
    );

    // Assert
    expect(address).toBe(ssh);
  });
});
