import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import fastifyStatic from '@fastify/static';
import fastifyWebsocket from '@fastify/websocket';
import type { Failure } from '@jsfsi-core/ts-crossplatform';
import Fastify, { type FastifyInstance, type FastifyReply } from 'fastify';
import { z } from 'zod';

import type { ServerEvent } from '#shared/contract/ServerEvent';

import type { CommandRouter } from '../../application/commands/CommandRouter';
import { failureView } from '../../application/commands/FailureView';
import type { OfficeEventHub } from '../../application/events/OfficeEventHub';
import type { OfficeQueries } from '../../application/OfficeQueries';
import type { FolderBrowser } from '../../application/ports/FolderBrowser';
import type { UsageQueries } from '../../application/UsageQueries';
import { FileNotFoundFailure } from '../../domain/models/files/failures/FileNotFoundFailure';
import { FileNotReadableFailure } from '../../domain/models/files/failures/FileNotReadableFailure';
import { InvalidPathFailure } from '../../domain/models/files/failures/InvalidPathFailure';
import { WorkspaceNotFoundFailure } from '../../domain/models/files/failures/WorkspaceNotFoundFailure';
import { FloorNotFoundFailure } from '../../domain/models/floor/failures/FloorNotFoundFailure';
import { FolderExistsFailure } from '../../domain/models/floor/failures/FolderExistsFailure';
import { FolderNotFoundFailure } from '../../domain/models/floor/failures/FolderNotFoundFailure';
import { TaskNotFoundFailure } from '../../domain/models/task/failures/TaskNotFoundFailure';
import type { FilesService } from '../../domain/services/files/FilesService';
import type { TasksService } from '../../domain/services/tasks/TasksService';
import type { FloorTerminals } from '../../domain/services/terminals/FloorTerminals';
import { type McpEndpointOptions, registerMcpEndpoint } from '../mcp/McpEndpoint';
import { RequestGuard } from './RequestGuard';
import { WEB_PAGE, withStorageFallback } from './SandboxedPage';

export type HttpServerOptions = {
  readonly router: CommandRouter;
  readonly queries: OfficeQueries;
  readonly usage: Pick<UsageQueries, 'report' | 'slots'>;
  readonly tasks: Pick<TasksService, 'transcript'>;
  readonly hub: OfficeEventHub;
  readonly folders: FolderBrowser;
  readonly files: Pick<
    FilesService,
    'workspaces' | 'find' | 'list' | 'read' | 'raw' | 'changes' | 'diff' | 'taskFiles' | 'taskDiff'
  >;
  readonly terminals: Pick<FloorTerminals, 'history'>;
  readonly token: string;
  readonly allowAnyHost: boolean;
  readonly webRoot?: string;
  /** The office's own MCP server for its agents; it checks each task's key itself. */
  readonly mcp?: McpEndpointOptions;
};

/** Room for a message's attachments: 50 MB of files is about 67 MB of base64. */
const BODY_LIMIT = 80 * 1024 * 1024;

export async function createHttpServer(options: HttpServerOptions): Promise<FastifyInstance> {
  const app = Fastify({ bodyLimit: BODY_LIMIT });
  const guard = new RequestGuard({ token: options.token, allowAnyHost: options.allowAnyHost });

  app.addHook('onRequest', async (request, reply) => {
    const verdict = guard.check({
      host: request.headers.host,
      url: request.url,
      authorization: request.headers.authorization,
      origin: request.headers.origin,
    });
    if (verdict === 'wrong-host') return reply.code(421).send({ name: 'WrongHostFailure' });
    if (verdict === 'unauthorized') return reply.code(401).send({ name: 'UnauthorizedFailure' });
  });

  await app.register(fastifyWebsocket);
  // Raw files are sent with `reply.sendFile`; the web app's own files too, when the office serves it.
  await app.register(fastifyStatic, {
    root: options.webRoot ?? process.cwd(),
    wildcard: false,
    serve: !!options.webRoot,
  });
  registerApi(app, options);
  registerFiles(app, options.files);
  registerTerminals(app, options.terminals);
  if (options.mcp) registerMcpEndpoint(app, options.mcp);
  if (options.webRoot) registerWebApp(app);
  else app.setNotFoundHandler((_request, reply) => reply.code(404).send({ name: 'NotFoundFailure' }));
  return app;
}

const newFolderSchema = z.object({ path: z.string().min(1).max(4000), name: z.string().max(4000) });

/** The status a failure to make a folder answers with. */
function newFolderStatus(failure: Failure): number {
  if (failure instanceof FolderNotFoundFailure) return 404;
  if (failure instanceof FolderExistsFailure) return 409;
  return 400;
}

function registerApi(app: FastifyInstance, { router, queries, usage, tasks, hub, folders }: HttpServerOptions): void {
  app.get('/api/snapshot', async (_request, reply) => {
    const [snapshot, failure] = await queries.snapshot();
    return failure ? reply.code(500).send(failureView(failure)) : snapshot;
  });

  app.post<{ Params: { name: string } }>('/api/commands/:name', (request) =>
    router.execute(request.params.name, request.body ?? {}),
  );

  app.get('/api/usage', (request) => usage.report(request.query));

  app.get('/api/slots', () => usage.slots());

  app.get<{ Params: { taskId: string } }>('/api/tasks/:taskId/transcript', async (request, reply) => {
    const [entries, failure] = await tasks.transcript(request.params.taskId);
    return failure ? reply.code(404).send(failureView(failure)) : entries;
  });

  app.get<{ Querystring: { path?: string } }>('/api/folders', async (request, reply) => {
    const [listing, failure] = await folders.list(request.query.path);
    return failure ? reply.code(404).send(failureView(failure)) : listing;
  });

  app.post('/api/folders', async (request, reply) => {
    const parsed = newFolderSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ name: 'InvalidRequestFailure' });
    const [listing, failure] = await folders.create(parsed.data.path, parsed.data.name);
    return failure ? reply.code(newFolderStatus(failure)).send(failureView(failure)) : listing;
  });

  app.get('/api/events', { websocket: true }, async (socket) => {
    const send = (event: ServerEvent) => socket.send(JSON.stringify(event));
    const unsubscribe = hub.subscribe(send);
    socket.on('close', unsubscribe);
    const [snapshot] = await queries.snapshot();
    if (snapshot) send({ type: 'snapshot', snapshot });
  });
}

/** Page addresses the web app routes itself: GETs outside the API whose last segment is not a file name. */
function isAppRoute(method: string, url: string): boolean {
  const { pathname } = new URL(url, 'http://office');
  return method === 'GET' && !pathname.startsWith('/api/') && !/\.[^/]*$/.test(pathname);
}

function registerWebApp(app: FastifyInstance): void {
  app.setNotFoundHandler((request, reply) =>
    isAppRoute(request.method, request.url)
      ? reply.sendFile('index.html')
      : reply.code(404).send({ name: 'NotFoundFailure' }),
  );
}

/** Files a browser could run scripts in: sent sandboxed, so they run apart from the office and cannot reach it. */
const SCRIPTED = /\.(html?|xhtml|svgz?|xml|xsl)$/i;

/**
 * A raw file opened as a page runs in an opaque origin: its scripts run, but it cannot read the office's storage, and its
 * requests to the office carry no origin the office accepts.
 */
export const RAW_SANDBOX = 'sandbox allow-scripts allow-forms allow-modals allow-popups allow-downloads';

type WorkspaceParams = { floorId: string; workspaceId: string };
type PathQuery = { path?: string };

function registerFiles(app: FastifyInstance, files: HttpServerOptions['files']): void {
  const send = <T>(reply: FastifyReply, [value, failure]: readonly [T, Failure | undefined]) =>
    failure ? reply.code(filesStatus(failure)).send(failureView(failure)) : value;

  app.get<{ Params: { floorId: string } }>('/api/floors/:floorId/workspaces', async (request, reply) =>
    send(reply, await files.workspaces(request.params.floorId)),
  );
  app.get<{ Params: { floorId: string }; Querystring: { q?: string } }>(
    '/api/floors/:floorId/find',
    async ({ params, query }, reply) => send(reply, await files.find(params.floorId, query.q)),
  );
  app.get<{ Params: WorkspaceParams; Querystring: PathQuery }>(
    '/api/floors/:floorId/workspaces/:workspaceId/list',
    async ({ params, query }, reply) => send(reply, await files.list(params.floorId, params.workspaceId, query.path)),
  );
  app.get<{ Params: WorkspaceParams; Querystring: PathQuery }>(
    '/api/floors/:floorId/workspaces/:workspaceId/read',
    async ({ params, query }, reply) => send(reply, await files.read(params.floorId, params.workspaceId, query.path)),
  );
  app.get<{ Params: WorkspaceParams }>(
    '/api/floors/:floorId/workspaces/:workspaceId/changes',
    async ({ params }, reply) => send(reply, await files.changes(params.floorId, params.workspaceId)),
  );
  app.get<{ Params: WorkspaceParams; Querystring: PathQuery }>(
    '/api/floors/:floorId/workspaces/:workspaceId/diff',
    async ({ params, query }, reply) => send(reply, await files.diff(params.floorId, params.workspaceId, query.path)),
  );
  app.get<{ Params: { taskId: string } }>('/api/tasks/:taskId/files', async (request, reply) =>
    send(reply, await files.taskFiles(request.params.taskId)),
  );
  app.get<{ Params: { taskId: string }; Querystring: PathQuery }>(
    '/api/tasks/:taskId/diff',
    async ({ params, query }, reply) => send(reply, await files.taskDiff(params.taskId, query.path)),
  );
  // The token is in the path, so a page's relative links (its styles, scripts and pictures) reach their files too.
  app.get<{ Params: WorkspaceParams & { '*': string } }>(
    '/api/raw/:token/:floorId/:workspaceId/*',
    async ({ params }, reply) => {
      const [file, failure] = await files.raw(params.floorId, params.workspaceId, params['*']);
      if (failure) return reply.code(filesStatus(failure)).send(failureView(failure));
      reply.header('X-Content-Type-Options', 'nosniff');
      if (SCRIPTED.test(file.path)) reply.header('Content-Security-Policy', RAW_SANDBOX);
      if (WEB_PAGE.test(file.path)) {
        const page = await readFile(join(file.root, file.path));
        return reply.type('text/html; charset=utf-8').send(withStorageFallback(page));
      }
      return reply.sendFile(file.path, file.root, { dotfiles: 'allow', cacheControl: false });
    },
  );
}

function registerTerminals(app: FastifyInstance, terminals: HttpServerOptions['terminals']): void {
  // What a tab printed before its pane opened; live output follows over the event stream, numbered after it.
  app.get<{ Params: { tabId: string } }>('/api/terminals/:tabId/history', async (request, reply) => {
    const [history, failure] = terminals.history(request.params.tabId);
    return failure ? reply.code(404).send(failureView(failure)) : history;
  });
}

function filesStatus(failure: Failure): number {
  if (failure instanceof InvalidPathFailure) return 400;
  if (failure instanceof FileNotReadableFailure) return 403;
  const missing = [FileNotFoundFailure, WorkspaceNotFoundFailure, FloorNotFoundFailure, TaskNotFoundFailure];
  return missing.some((kind) => failure instanceof kind) ? 404 : 500;
}
