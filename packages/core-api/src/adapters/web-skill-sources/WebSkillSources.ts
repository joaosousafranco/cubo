import { mkdtemp, rm } from 'node:fs/promises';
import { Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import {
  AGENT_FILE,
  type RepositorySkillFile,
  RepositorySkills,
} from '../../domain/models/RepositorySkills';
import { MAX_SKILL_FILES, type SkillFile } from '../../domain/models/Skill';
import type { RegistrySnapshot, SourceRoute } from '../../domain/models/SkillSource';
import { SkillSourceFailure } from '../../domain/models/SkillSourceFailure';
import type { SkillSourceReader } from '../../domain/ports/SkillSourceReader';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { GitCommand } from '../git-command/GitCommand';

const MAX_PAGE = 5_000_000;
const MAX_SKILLS = 200;
const PAGE_TIMEOUT_MS = 20_000;
const PORT_TIMEOUT_MS = 3_000;
const SSH_PORT = 22;
const COMMIT = /^[0-9a-f]{7,40}$/i;
/** ssh never asks for a password or a passphrase: a key the agent has, or nothing. */
const SSH_ENV = { GIT_SSH_COMMAND: 'ssh -o BatchMode=yes -o ConnectTimeout=10' };

type Git = (
  cwd: string,
  args: readonly string[],
  env?: Readonly<Record<string, string>>,
) => ReturnType<GitCommand['run']>;

/**
 * Reads skill sources over the network: a page with a plain GET, a repository with a shallow clone that downloads no
 * file until it is read and checks nothing out, so nothing of it runs. Only the SKILL.md files are read, and a skill's folder when it is installed.
 */
@Injectable()
export class WebSkillSources implements SkillSourceReader {
  protected readonly portTimeoutMs: number = PORT_TIMEOUT_MS;

  constructor(
    private readonly git: GitCommand,
    private readonly repositorySkills: RepositorySkills,
  ) {}

  async page(url: string): Promise<Result<string, SkillSourceFailure>> {
    try {
      const response = await this.fetchPage(url, {
        headers: { accept: 'text/html' },
        signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
      });
      if (!response.ok) return Fail(new SkillSourceFailure(`${url} answered ${response.status}.`));
      const html = await response.text();
      return html.length > MAX_PAGE
        ? Fail(new SkillSourceFailure(`${url} is too big to read.`))
        : Ok(html);
    } catch (error) {
      return Fail(
        new SkillSourceFailure(
          `${url} could not be read: ${error instanceof Error ? error.message : error}`,
        ),
      );
    }
  }

  async repository(
    url: string,
  ): Promise<Result<readonly RepositorySkillFile[], SkillSourceFailure>> {
    return this.cloned(url, async (show, paths) => {
      const skills = paths
        .filter((path) => path === 'SKILL.md' || path.endsWith('/SKILL.md'))
        .slice(0, MAX_SKILLS);
      const types = paths
        .filter((path) => path === AGENT_FILE || path.endsWith(`/${AGENT_FILE}`))
        .slice(0, MAX_SKILLS);
      const files: RepositorySkillFile[] = [];
      for (const path of types) {
        const [text, readFailure] = await show(path);
        if (readFailure) return Fail(readFailure);
        files.push({ path, text, files: 0 });
      }
      for (const path of skills) {
        const [text, readFailure] = await show(path);
        if (readFailure) return Fail(readFailure);
        const inside = this.repositorySkills.folderOf(path);
        const others = paths.filter(
          (each) => each !== path && (inside === '' || each.startsWith(`${inside}/`)),
        );
        files.push({ path, text, files: inside === '' ? 0 : others.length });
      }
      return Ok(files);
    });
  }

  async skillFolder(
    url: string,
    folder: string,
  ): Promise<Result<readonly SkillFile[], SkillSourceFailure>> {
    return this.cloned(url, async (show, paths) => {
      const inside = paths
        .filter((path) => path.startsWith(`${folder}/`) && path !== `${folder}/SKILL.md`)
        .slice(0, MAX_SKILL_FILES);
      const files: SkillFile[] = [];
      for (const path of inside) {
        const [text, readFailure] = await show(path);
        if (readFailure) return Fail(readFailure);
        files.push({ path: path.slice(folder.length + 1), text });
      }
      return Ok(files);
    });
  }

  async snapshot(url: string, ref?: string): Promise<Result<RegistrySnapshot, SkillSourceFailure>> {
    const parent = await mkdtemp(join(tmpdir(), 'cubo-registry-'));
    const folder = join(parent, 'repo');
    const git: Git = (cwd, args, env) => this.git.run(cwd, args, env);
    try {
      const [route, cloneFailure] = await this.reach(git, url, ref, folder);
      if (cloneFailure) return Fail(cloneFailure);
      const pin = ref && COMMIT.test(ref) ? `${ref}^{commit}` : 'HEAD';
      const [resolved, pinFailure] = await git(folder, ['rev-parse', '--verify', '--quiet', pin]);
      if (pinFailure) return Fail(new SkillSourceFailure(`${url} has no commit ${ref}.`));
      const commit = resolved.trim();
      const [listing, listFailure] = await git(folder, [
        'ls-tree',
        '-r',
        '--name-only',
        '-z',
        commit,
      ]);
      if (listFailure) return Fail(new SkillSourceFailure(listFailure.message));
      const paths = listing.split('\0').filter(Boolean);
      const show = async (path: string): Promise<Result<string, SkillSourceFailure>> => {
        const [text, failure] = await git(folder, ['show', `${commit}:${path}`]);
        return failure ? Fail(new SkillSourceFailure(failure.message)) : Ok(text);
      };
      const skills: RegistrySnapshot['skills'][number][] = [];
      for (const path of paths
        .filter((each) => each === 'SKILL.md' || each.endsWith('/SKILL.md'))
        .slice(0, MAX_SKILLS)) {
        const [text, failure] = await show(path);
        if (failure) return Fail(failure);
        const inside = this.repositorySkills.folderOf(path);
        const others =
          inside === ''
            ? []
            : paths
                .filter((each) => each.startsWith(`${inside}/`) && each !== path)
                .slice(0, MAX_SKILL_FILES);
        const files: SkillFile[] = [];
        for (const other of others) {
          const [content, otherFailure] = await show(other);
          if (otherFailure) return Fail(otherFailure);
          files.push({ path: other.slice(inside.length + 1), text: content });
        }
        skills.push({ path, text, files });
      }
      const agentTypes: RegistrySnapshot['agentTypes'][number][] = [];
      for (const path of paths
        .filter((each) => each === AGENT_FILE || each.endsWith(`/${AGENT_FILE}`))
        .slice(0, MAX_SKILLS)) {
        const [text, failure] = await show(path);
        if (failure) return Fail(failure);
        agentTypes.push({ path, text });
      }
      return Ok({ route, commit, skills, agentTypes });
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  }

  /**
   * Clones the repository at its pin without checking anything out: over https, else over ssh when its host takes ssh
   * connections. A commit needs its history; a branch or a tag only its last commit.
   */
  private async reach(
    git: Git,
    url: string,
    ref: string | undefined,
    folder: string,
  ): Promise<Result<SourceRoute, SkillSourceFailure>> {
    const pinned =
      ref && !COMMIT.test(ref) ? ['--depth', '1', '--branch', ref] : ref ? [] : ['--depth', '1'];
    const clone = (address: string, env?: Readonly<Record<string, string>>) =>
      git(
        tmpdir(),
        [
          'clone',
          ...pinned,
          '--filter=blob:none',
          '--no-checkout',
          '--quiet',
          '--',
          address,
          folder,
        ],
        env,
      );
    const [, httpsFailure] = await clone(url);
    if (!httpsFailure) return Ok('https');
    const failed = `${url} could not be cloned: ${httpsFailure.message}`;
    if (!URL.canParse(url)) return Fail(new SkillSourceFailure(failed));
    const address = new URL(url);
    if (!(await this.portOpen(address.hostname, SSH_PORT))) {
      return Fail(new SkillSourceFailure(`${failed} Its host takes no ssh connections either.`));
    }
    await rm(folder, { recursive: true, force: true });
    const [, sshFailure] = await clone(this.sshAddress(address), SSH_ENV);
    return sshFailure
      ? Fail(new SkillSourceFailure(`${failed} Over ssh: ${sshFailure.message}`))
      : Ok('ssh');
  }

  /** Clones the repository without checking anything out, lists its files and hands them to `work`, then cleans up. */
  private async cloned<T>(
    url: string,
    work: (show: Show, paths: readonly string[]) => Promise<Result<T, SkillSourceFailure>>,
  ): Promise<Result<T, SkillSourceFailure>> {
    const parent = await mkdtemp(join(tmpdir(), 'cubo-source-'));
    const folder = join(parent, 'repo');
    try {
      const git = (cwd: string, args: readonly string[]) => this.git.run(cwd, args);
      const clone = [
        'clone',
        '--depth',
        '1',
        '--filter=blob:none',
        '--no-checkout',
        '--quiet',
        '--',
        url,
        folder,
      ];
      const [, cloneFailure] = await git(tmpdir(), clone);
      if (cloneFailure)
        return Fail(new SkillSourceFailure(`${url} could not be cloned: ${cloneFailure.message}`));
      const [listing, listFailure] = await git(folder, [
        'ls-tree',
        '-r',
        '--name-only',
        '-z',
        'HEAD',
      ]);
      if (listFailure) return Fail(new SkillSourceFailure(listFailure.message));
      const show: Show = async (path) => {
        const [text, failure] = await git(folder, ['show', `HEAD:${path}`]);
        return failure ? Fail(new SkillSourceFailure(failure.message)) : Ok(text);
      };
      return await work(show, listing.split('\0').filter(Boolean));
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  }

  /** The ssh address of a repository's https one: `git@host:owner/repo.git`. */
  sshAddress(url: URL): string {
    const path = url.pathname.replace(/^\/+/, '').replace(/\/+$/, '');
    return `git@${url.hostname}:${path.endsWith('.git') ? path : `${path}.git`}`;
  }

  protected fetchPage(url: string, init: RequestInit): Promise<Response> {
    return fetch(url, init);
  }

  /** Whether a host takes connections on a port: a TCP connection opens within a few seconds. */
  protected portOpen(host: string, port: number): Promise<boolean> {
    return new Promise((resolve) => {
      const socket = new Socket({ signal: AbortSignal.timeout(this.portTimeoutMs) });
      socket.once('connect', () => {
        socket.destroy();
        resolve(true);
      });
      socket.once('error', () => resolve(false));
      socket.connect(port, host);
    });
  }
}

type Show = (path: string) => Promise<Result<string, SkillSourceFailure>>;
