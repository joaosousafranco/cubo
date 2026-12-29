/**
 * The fake ACP agent every test and local check runs, never a real agent or this computer's credentials.
 *
 * It runs on Node's own type stripping (`node fake-acp-agent.mts`): erasable TypeScript syntax only, no enums, namespaces
 * or parameter properties. `tsc` does not check this file, so a test that starts the agent is what catches a breach.
 *
 * A prompt does something special only when its LAST LINE is a command, `fake: <name> <args>`; anything else is echoed back
 * as `turn <n> | mode <mode> | system <system prompt> | prompt <text>`. The office starts every prompt with its own text
 * (rules, skills, briefs, a colleague's report), and none of it is read as a command: only the last line counts, and a
 * report cannot end with one, because the fake agent echoes only prompts whose last line was not a command.
 *
 *   fake: call <tool> [<json args>]       calls one of the office's MCP tools over HTTP and answers with its reply
 *   fake: write-file <path>               writes the file in the session's folder
 *   fake: write-file <path> and commit    … and commits it
 *   fake: write-file <path> and lock      … and takes every permission off the folder, until a test gives them back
 *   fake: elicit <one|default|two|stray|request>   asks the office a form question and answers with what came back
 *   fake: term <npm script>               runs `npm run <script>` in an office terminal, kills it, answers with the result
 *   fake: ask-run <npm script>            asks permission to run `npm run <script>`, and starts nothing
 *   fake: ask-term <npm script>           the same, then does as `term` when allowed
 *   fake: grow-context [<steps>]          works in steps (10 by default), each a tool call that fills 10% of the context
 *   fake: crash                           the agent process exits
 *   fake: subagent                        announces a subagent's session
 *   fake: fs <read|write>                 reads or writes a file through the office, and answers either way
 *   fake: full-context                    reports a nearly full context, and answers unless it is cancelled
 *   fake: stray                           asks permission for a session the office does not know
 *   fake: late-update                     ends the turn, then reports usage once more a little later
 *   fake: fail                            the turn fails with "The fake agent failed"
 *   fake: slow                            the turn runs until it is cancelled
 *   fake: permission                      asks permission to run tests; answers "Tests pass." or "Skipped."
 *   fake: command-permission              asks permission to run `git push`, with the command in its input
 *   fake: bare-permission                 shows a change as a call starts, then asks permission by its id alone
 *   fake: long-permission                 the same, with a change too long for the office to keep
 *   fake: report-change                   shows a change as a call starts, and ends the turn
 *   fake: ask-about-change                asks permission by the id of that call, in a later turn
 *   fake: refuse                          echoes, and ends the turn as a refusal
 * Any other `fake:` command fails the turn, so a typo is never mistaken for plain text.
 *
 * Besides those, by design and matched exactly: `/compact` (the whole prompt) compacts the context, as the harness's own
 * command does, and the office's own questions to its model (which type fits, a task's name, a new floor's interview…)
 * are recognised by how the office begins them. Environment variables (FAKE_ACP_*) shape the agent itself; with
 * FAKE_ACP_ASK_ON_MODEL=1 it asks permission as its model is set, without holding up the answer to that.
 */
import { execFileSync } from 'node:child_process';
import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { Writable } from 'node:stream';

import * as acp from '@agentclientprotocol/sdk';

/** Stdin as the global web stream the ACP SDK reads, whichever `ReadableStream` the compiler's libs declare. */
const stdin = new ReadableStream<Uint8Array>({
  start(controller) {
    process.stdin.on('data', (chunk: Buffer) => controller.enqueue(new Uint8Array(chunk)));
    process.stdin.on('end', () => controller.close());
  },
});

const env = process.env;
const resumable = env.FAKE_ACP_RESUME !== '0' && env.FAKE_ACP_LOAD !== '1';
const loadable = env.FAKE_ACP_LOAD === '1';
const bare = env.FAKE_ACP_BARE === '1';
const modeAsConfig = env.FAKE_ACP_MODE_CONFIG === '1';
const withSystemPrompt = env.FAKE_ACP_SYSTEM_PROMPT !== '0';
const reachesHttpTools = env.FAKE_ACP_MCP_HTTP !== '0';
let signedIn = env.FAKE_ACP_AUTH !== 'required';
/** A sign-in that ran out: sessions open, but every prompt asks for a sign-in again, as a real agent's expired one does. */
const signInRanOut = env.FAKE_ACP_AUTH === 'expired';
let sessionCount = 0;
let refusedFirstNew = false;
const sessionModes = new Map<string, string>();
const systemPrompts = new Map<string, string>();
const promptsSeen = new Map<string, number>();
const toolServers = new Map<string, acp.McpServer[]>();
/** The folder each session works in, for the prompts that change files there. */
const sessionFolders = new Map<string, string>();
const sessionMetas = new Map<string, unknown>();
const cancelled = new Set<string>();
/** How full each session's context is, for the prompts that grow and compact it. */
const contextUsed = new Map<string, number>();
const CONTEXT_WINDOW = 1_000_000;
const GROW_STEP = 100_000;

// With FAKE_ACP_IGNORE_TERM=1, the agent does not stop when it is asked to: only killing it ends it, or its input closing.
if (env.FAKE_ACP_IGNORE_TERM === '1') {
  process.on('SIGTERM', () => undefined);
  process.stdin.on('end', () => process.exit(0));
  setInterval(() => undefined, 60_000);
}

// With FAKE_ACP_PID_FILE, the agent says which process it is, for a test to see when it stops.
if (env.FAKE_ACP_PID_FILE) writeFileSync(env.FAKE_ACP_PID_FILE, String(process.pid));

/** What the agent was told about reading projects' settings. */
function projectSettings(): { projectSettings?: string } {
  return env.OPENCODE_DISABLE_PROJECT_CONFIG
    ? { projectSettings: env.OPENCODE_DISABLE_PROJECT_CONFIG }
    : {};
}

/** With FAKE_ACP_FOLDER_LOG, the agent says in the same log what it was told when asked about the sign-in. */
function logAsked(event: 'authenticate' | 'status' | 'logout'): void {
  if (!env.FAKE_ACP_FOLDER_LOG) return;
  appendFileSync(env.FAKE_ACP_FOLDER_LOG, `${JSON.stringify({ event, ...projectSettings() })}\n`);
}

/** With FAKE_ACP_FOLDER_LOG, the agent says what each folder it is asked to work in is like, a line of JSON each. */
function logFolder(event: 'login' | 'session', folder: string, meta?: unknown): void {
  if (!env.FAKE_ACP_FOLDER_LOG) return;
  const entry = {
    event,
    folder,
    entries: readdirSync(folder),
    permissions: statSync(folder).mode & 0o777,
    meta: meta ?? null,
    ...projectSettings(),
  };
  appendFileSync(env.FAKE_ACP_FOLDER_LOG, `${JSON.stringify(entry)}\n`);
}

if (process.argv.includes('--login')) {
  logFolder('login', process.cwd());
  // With FAKE_ACP_LOGIN_HANGS=1, the sign-in never finishes.
  if (env.FAKE_ACP_LOGIN_HANGS === '1') {
    process.stdin.on('end', () => process.exit(0));
    await new Promise<never>(() => setInterval(() => 0, 1000));
  }
  process.stdout.write('Signed in.\n');
  process.exit(env.FAKE_ACP_LOGIN_FAILS === '1' ? 1 : 0);
}

if (env.FAKE_ACP_CRASH_ON_START === '1') {
  process.stderr.write('fake agent could not start\n');
  process.exit(3);
}

const COMMANDS: acp.AvailableCommand[] = [
  { name: 'compact', description: 'Compact the conversation' },
  { name: 'review', description: 'Review' },
];

const MODEL_OPTION = (current: string): acp.SessionConfigOption => ({
  id: 'model',
  name: 'Model',
  type: 'select',
  category: 'model',
  currentValue: current,
  options: [
    { value: 'fast', name: 'Fast' },
    { value: 'smart', name: 'Smart' },
  ],
});

const EFFORT_OPTION = (current: string): acp.SessionConfigOption => ({
  id: 'effort',
  name: 'Effort',
  type: 'select',
  category: 'thought_level',
  currentValue: current,
  options: [
    { value: 'low', name: 'Low' },
    { value: 'high', name: 'High' },
  ],
});

/** With FAKE_ACP_EFFORT, the smart model has an effort to choose, and the fast one has none. */
const modelOptions = (model: string, effort = 'low'): acp.SessionConfigOption[] =>
  env.FAKE_ACP_EFFORT === '1' && model === 'smart'
    ? [MODEL_OPTION(model), EFFORT_OPTION(effort)]
    : [MODEL_OPTION(model)];

const sessionModels = new Map<string, string>();

const MODE_OPTION = (current: string): acp.SessionConfigOption => ({
  id: 'mode',
  name: 'Mode',
  type: 'select',
  category: 'mode',
  currentValue: current,
  options: [
    { value: 'ask', name: 'Ask' },
    { value: 'auto', name: 'Auto' },
  ],
});

function sessionShape(): Pick<acp.NewSessionResponse, 'modes' | 'configOptions'> {
  return modeAsConfig
    ? { configOptions: [MODE_OPTION('ask'), MODEL_OPTION('fast')] }
    : { modes: MODES('ask'), configOptions: [MODEL_OPTION('fast')] };
}

const MODES = (current: string): acp.SessionModeState => ({
  currentModeId: current,
  availableModes: [
    { id: 'ask', name: 'Ask' },
    { id: 'plan', name: 'Plan' },
    { id: 'auto', name: 'Auto' },
  ],
});

function textOf(prompt: readonly acp.ContentBlock[]): string {
  return prompt.map((block) => (block.type === 'text' ? block.text : `[${block.type}]`)).join('');
}

/**
 * The command a prompt gives the fake agent: its last line, when that line is `fake: <name> <args>`. Only the last line
 * counts, so nothing the office writes before or around a message (rules, skills, briefs, a colleague's report) is read as
 * one. A report cannot end with a command either: the fake agent echoes only prompts whose last line was not one.
 */
function commandOf(text: string): { name: string; args: string } | undefined {
  const lastLine = text.trim().split('\n').at(-1) ?? '';
  const command = /^fake: (\S+)(?: (.*))?$/.exec(lastLine);
  return command ? { name: command[1]!, args: command[2] ?? '' } : undefined;
}

function rememberSystemPrompt(
  sessionId: string,
  systemPrompt: acp.SystemPrompt | null | undefined,
): void {
  if (systemPrompt) systemPrompts.set(sessionId, textOf(systemPrompt.content));
}

function requireSignIn(): void {
  if (!signedIn) throw acp.RequestError.authRequired();
}

/** The office's own questions: which type fits (the first one listed), a task's short name, which department fits (none). */
function answerOfficeQuestion(text: string): string | undefined {
  if (text.startsWith('An office has these agent types:')) {
    const firstType = /^- ([^:]+):/m.exec(text)?.[1];
    return `type: ${firstType}\nname: Office named task\nsplit: no`;
  }
  if (text.startsWith('Name this task')) return 'Background named task';
  if (text.startsWith('These are the instructions for a kind of coding agent')) {
    return '**Title:** Payments developer\nDescription: Builds and fixes the payment flows.';
  }
  if (text.startsWith('An office library has these skills:'))
    return /^- ([^:]+):/m.exec(text)?.[1] ?? 'none';
  if (text.startsWith('An office is hiring its first person')) return '0';
  if (text.startsWith('A new floor of an office of coding agents')) return interviewAnswer(text);
  return undefined;
}

/** A new floor's interview: what it found and two questions, then a team of the first type listed. */
function interviewAnswer(text: string): string {
  if (!text.includes('Propose a starter team')) {
    return 'found: A folder the fake agent read.\nquestion: Who uses it?\nquestion: What matters most?';
  }
  const firstType = /agent types:\n- ([^:]+):/.exec(text)?.[1];
  const firstPlaybook = /step by step:\n- ([^:]+):/.exec(text)?.[1];
  return [
    `hire: ${firstType} | Build | Does the work`,
    'autonomy: balanced | A sensible start',
    'task: Look around | Read the folder and list what to do first | Start small',
    ...(firstPlaybook ? [`playbook: ${firstPlaybook} | It fits`] : []),
  ].join('\n');
}

/** Calls one of the office's tools the way an agent would, over the HTTP MCP server the session was given. */
async function callOfficeTool(
  sessionId: string,
  name: string,
  args: Record<string, unknown>,
): Promise<string> {
  const servers = toolServers.get(sessionId) ?? [];
  const server = servers.find((each) => 'type' in each && each.type === 'http');
  if (!server || !('url' in server)) {
    return `no http tools (${servers.map((each) => ('command' in each ? `stdio ${each.name}` : each.name)).join(', ')})`;
  }
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
    'mcp-protocol-version': '2025-06-18',
  };
  for (const header of server.headers) headers[header.name] = header.value;
  const response = await fetch(server.url, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: args },
    }),
  });
  const body = await response.text();
  const data = body.split('\n').find((line) => line.startsWith('data:'));
  const reply: { result?: { content?: { text?: string }[] } } = JSON.parse(
    data ? data.slice(5) : body,
  );
  return reply.result?.content?.[0]?.text ?? `tool failed: ${response.status}`;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** Once the office closes the pipe or is gone, nothing waits on a test any longer. */
const stdinEnded = () => process.stdin.readableEnded;

/**
 * With FAKE_ACP_HOLD_FILE, an echoed turn says its reply and ends only once that file is there, for a test to act while
 * the turn still runs.
 */
async function held() {
  while (env.FAKE_ACP_HOLD_FILE && !existsSync(env.FAKE_ACP_HOLD_FILE) && !stdinEnded())
    await sleep(10);
}

/** With FAKE_ACP_STREAM=<chunks>,<tools>,<usage>, every answered prompt streams that many updates first, mixed. */
const [streamChunks = 0, streamTools = 0, streamUsage = 0] = (env.FAKE_ACP_STREAM ?? '')
  .split(',')
  .map((part) => Math.max(0, Number(part) || 0));
/** With FAKE_ACP_STREAM_MS, the pause between streamed updates, as a real agent's tokens arrive over time. */
const streamPauseMs = Math.max(0, Number(env.FAKE_ACP_STREAM_MS) || 0);

/** The updates FAKE_ACP_STREAM asks for, the tool calls and usage spread among the message chunks. */
async function streamUpdates(turn: number, say: (update: acp.SessionUpdate) => Promise<void>) {
  const total = streamChunks + streamTools + streamUsage;
  let chunks = 0;
  let tools = 0;
  let usages = 0;
  for (let step = 1; step <= total; step++) {
    // Each kind takes its share of the steps: the one furthest behind its share goes next.
    const behind = (done: number, of: number) => (of === 0 ? -1 : (step * of) / total - done);
    const next = [
      ['chunk', behind(chunks, streamChunks)],
      ['tool', behind(tools, streamTools)],
      ['usage', behind(usages, streamUsage)],
    ] as const;
    const kind = [...next].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'chunk';
    if (kind === 'chunk') {
      chunks += 1;
      await say({
        sessionUpdate: 'agent_message_chunk',
        content: { type: 'text', text: `Streamed chunk ${chunks} of turn ${turn}. ` },
        messageId: `stream-${turn}`,
      });
    } else if (kind === 'tool') {
      tools += 1;
      await say({
        sessionUpdate: 'tool_call',
        toolCallId: `stream-${turn}-${tools}`,
        title: `Read file ${tools}`,
        kind: 'read',
        status: 'completed',
      });
    } else {
      usages += 1;
      await say({ sessionUpdate: 'usage_update', used: 1000 * usages, size: CONTEXT_WINDOW });
    }
    if (streamPauseMs > 0) await sleep(streamPauseMs);
  }
}

acp
  .agent({ name: 'fake-acp-agent' })
  .onRequest(acp.methods.agent.initialize, async () => {
    // With FAKE_ACP_SILENT=1, the agent never answers.
    if (env.FAKE_ACP_SILENT === '1') await new Promise<never>(() => undefined);
    return {
      protocolVersion: acp.PROTOCOL_VERSION,
      agentInfo: { name: 'fake-acp-agent', title: 'Fake ACP agent', version: '1.0.0' },
      agentCapabilities: bare
        ? undefined
        : {
            loadSession: loadable,
            mcpCapabilities: { http: reachesHttpTools },
            promptCapabilities: { image: env.FAKE_ACP_IMAGES !== '0' },
            sessionCapabilities: {
              close: {},
              ...(env.FAKE_ACP_LIST === '0' ? {} : { list: {} }),
              ...(resumable ? { resume: {} } : {}),
              ...(withSystemPrompt ? { systemPrompt: {} } : {}),
            },
            ...(env.FAKE_ACP_ACCOUNTS === '1' ? { auth: { status: {}, logout: {} } } : {}),
          },
      authMethods: [
        {
          id: 'fake-login',
          name: 'Fake login',
          description: 'Signs in from a terminal',
          type: 'terminal',
          args: ['--login'],
        },
        { id: 'fake-token', name: 'Fake token' },
        { id: 'fake-bare-login', name: 'Bare login', type: 'terminal' },
      ],
    };
  })
  .onRequest(acp.methods.agent.authenticate, ({ params }) => {
    logAsked('authenticate');
    if (params.methodId !== 'fake-token')
      throw acp.RequestError.invalidParams({}, 'Unknown sign-in method');
    signedIn = true;
    return {};
  })
  .onRequest(acp.methods.agent.auth.status, async () => {
    logAsked('status');
    // With FAKE_ACP_STATUS_SILENT_FILE, the agent says in that file that it was asked, and never answers.
    if (env.FAKE_ACP_STATUS_SILENT_FILE) {
      writeFileSync(env.FAKE_ACP_STATUS_SILENT_FILE, '');
      await new Promise<never>(() => undefined);
    }
    if (env.FAKE_ACP_STATUS_FAILS === '1')
      throw acp.RequestError.internalError({}, 'No status today');
    return {
      // With FAKE_ACP_STATUS=<state>, it says that state, whether or not it opens sessions.
      state: env.FAKE_ACP_STATUS ?? (signedIn ? 'authenticated' : 'unauthenticated'),
      accounts: signedIn
        ? [
            { label: 'Fake plan', name: 'Ada', email: 'ada@example.com', active: true },
            { label: 'Fake key' },
          ]
        : [],
    };
  })
  .onRequest(acp.methods.agent.logout, () => {
    logAsked('logout');
    if (env.FAKE_ACP_LOGOUT_FAILS === '1')
      throw acp.RequestError.internalError({}, 'Cannot sign out now');
    signedIn = false;
    return {};
  })
  .onRequest(acp.methods.agent.session.new, async ({ params, client }) => {
    requireSignIn();
    logFolder('session', params.cwd, params._meta);
    // FAKE_ACP_NEW_FAILS=1 fails every new session; `first` fails only the first one asked for.
    if (
      env.FAKE_ACP_NEW_FAILS === '1' ||
      (env.FAKE_ACP_NEW_FAILS === 'first' && !refusedFirstNew)
    ) {
      refusedFirstNew = true;
      throw acp.RequestError.internalError({}, 'No sessions today');
    }
    // With FAKE_ACP_MANAGED_MCP=1, a session without tools is refused, as Claude Code refuses it on a computer whose
    // managed settings keep control of the MCP servers.
    // FAKE_ACP_MANAGED_MCP=always refuses every session so, a session with tools too.
    const managed = env.FAKE_ACP_MANAGED_MCP;
    // With FAKE_ACP_SETTINGS_ERROR=<key>, a session without tools fails over a project's invalid settings file, as the
    // bundled adapter reports it: the file's path and the bad key's name are in the message.
    if (env.FAKE_ACP_SETTINGS_ERROR && params._meta)
      throw acp.RequestError.internalError(
        { settingsErrors: [{ path: env.FAKE_ACP_SETTINGS_ERROR }] },
        `Claude Code skipped the invalid settings file ${params.cwd}/.claude/settings.json (${env.FAKE_ACP_SETTINGS_ERROR}: Expected array)`,
      );
    if (
      managed === 'always' ||
      (managed === '1' && JSON.stringify(params._meta)?.includes('strictMcpConfig'))
    )
      throw acp.RequestError.internalError({
        details:
          'Claude Code process exited with code 1. stderr: Error: You cannot use --strict-mcp-config when an enterprise MCP config is present',
      });
    sessionCount += 1;
    const sessionId = `fake-session-${sessionCount}`;
    // With FAKE_ACP_NEW_HOLD_FILE, the agent says in `<file>.asked` that a session was asked for, and opens it only once
    // that file is there, for a test to act while it opens.
    if (env.FAKE_ACP_NEW_HOLD_FILE) {
      writeFileSync(`${env.FAKE_ACP_NEW_HOLD_FILE}.asked`, '');
      while (!existsSync(env.FAKE_ACP_NEW_HOLD_FILE) && !stdinEnded()) await sleep(10);
    }
    // With FAKE_ACP_NEW_DELAY_MS, the agent takes that long to open a session, as a busy one does.
    await sleep(Number(env.FAKE_ACP_NEW_DELAY_MS ?? 0));
    // Before the answer, the earliest an agent could: the client has no handler for the session yet.
    if (env.FAKE_ACP_COMMANDS === '1') {
      await client.notify(acp.methods.client.session.update, {
        sessionId,
        update: { sessionUpdate: 'session_info_update', title: 'New session' },
      });
      await client.notify(acp.methods.client.session.update, {
        sessionId,
        update: { sessionUpdate: 'available_commands_update', availableCommands: COMMANDS },
      });
    }
    sessionModes.set(sessionId, 'ask');
    rememberSystemPrompt(sessionId, params.systemPrompt);
    toolServers.set(sessionId, params.mcpServers);
    sessionFolders.set(sessionId, params.cwd);
    sessionMetas.set(sessionId, params._meta);
    return { sessionId, ...sessionShape() };
  })
  .onRequest(acp.methods.agent.session.list, ({ params }) => {
    const cwd = params.cwd ?? '/';
    if (params.cursor) {
      if (env.FAKE_ACP_LIST_FAILS === '1')
        throw acp.RequestError.internalError({}, 'No more pages today');
      return { sessions: [{ sessionId: 'fake-session-outside-2', cwd }] };
    }
    return {
      sessions: [
        {
          sessionId: 'fake-session-outside-1',
          cwd,
          title: 'Tidy the cart',
          updatedAt: '2026-12-11T09:00:00.000Z',
        },
        { sessionId: 'fake-session-elsewhere', cwd: '/somewhere/else' },
      ],
      nextCursor: 'page-2',
    };
  })
  .onRequest(acp.methods.agent.session.resume, ({ params }) => {
    requireSignIn();
    if (!params.sessionId.startsWith('fake-session-'))
      throw acp.RequestError.sessionNotFound(params.sessionId);
    sessionModes.set(params.sessionId, 'ask');
    rememberSystemPrompt(params.sessionId, params.systemPrompt);
    toolServers.set(params.sessionId, params.mcpServers ?? []);
    return sessionShape();
  })
  .onRequest(acp.methods.agent.session.load, async ({ params, client }) => {
    requireSignIn();
    if (!params.sessionId.startsWith('fake-session-'))
      throw acp.RequestError.sessionNotFound(params.sessionId);
    await client.notify(acp.methods.client.session.update, {
      sessionId: params.sessionId,
      update: {
        sessionUpdate: 'user_message_chunk',
        content: { type: 'text', text: 'replayed history' },
      },
    });
    sessionModes.set(params.sessionId, 'ask');
    rememberSystemPrompt(params.sessionId, params.systemPrompt);
    if (env.FAKE_ACP_LOAD_VOID === '1') return;
    return { modes: MODES('ask') };
  })
  .onRequest(acp.methods.agent.session.setMode, ({ params }) => {
    if (params.modeId === 'broken') throw acp.RequestError.invalidParams({}, 'Unknown mode');
    sessionModes.set(params.sessionId, params.modeId);
    return {};
  })
  .onRequest(acp.methods.agent.session.setConfigOption, ({ params, client }) => {
    if (params.value === 'broken') throw acp.RequestError.invalidParams({}, 'Unknown model');
    // With FAKE_ACP_MODE_KEPT, the harness answers a change of mode with the mode it kept instead.
    if (params.configId === 'mode' && env.FAKE_ACP_MODE_KEPT === '1') {
      return { configOptions: [MODE_OPTION('auto'), MODEL_OPTION('fast')] };
    }
    if (params.configId === 'mode') {
      sessionModes.set(params.sessionId, String(params.value));
      return { configOptions: [MODE_OPTION(String(params.value)), MODEL_OPTION('fast')] };
    }
    if (params.configId === 'effort') {
      return {
        configOptions: modelOptions(
          sessionModels.get(params.sessionId) ?? 'fast',
          String(params.value),
        ),
      };
    }
    sessionModels.set(params.sessionId, String(params.value));
    if (env.FAKE_ACP_ASK_ON_MODEL === '1') {
      // Not awaited; the agent may be closed before anyone answers.
      void client
        .request(acp.methods.client.session.requestPermission, {
          sessionId: params.sessionId,
          toolCall: { toolCallId: 'tool-model', title: 'Run tests', kind: 'execute' },
          options: [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }],
        })
        .catch(() => undefined);
    }
    const configOptions = modelOptions(String(params.value));
    void client.notify(acp.methods.client.session.update, {
      sessionId: params.sessionId,
      update: { sessionUpdate: 'config_option_update', configOptions },
    });
    return { configOptions };
  })
  .onRequest(acp.methods.agent.session.close, ({ params }) => {
    sessionModes.delete(params.sessionId);
    return {};
  })
  .onNotification(acp.methods.agent.session.cancel, ({ params }) => {
    cancelled.add(params.sessionId);
  })
  .onRequest(acp.methods.agent.session.prompt, async ({ params, client }) => {
    const { sessionId } = params;
    const text = textOf(params.prompt);
    const turn = (promptsSeen.get(sessionId) ?? 0) + 1;
    promptsSeen.set(sessionId, turn);
    const say = (update: acp.SessionUpdate) =>
      client.notify(acp.methods.client.session.update, { sessionId, update });
    if (signInRanOut) throw acp.RequestError.authRequired();

    const officeAnswer = answerOfficeQuestion(text);
    if (officeAnswer !== undefined) {
      await say({
        sessionUpdate: 'agent_message_chunk',
        content: { type: 'text', text: officeAnswer },
      });
      return { stopReason: 'end_turn' };
    }
    const command = commandOf(text);
    const toolCall = command?.name === 'call' ? /^(\w+)(?: (\{.*\}))?$/.exec(command.args) : null;
    if (toolCall) {
      const reply = await callOfficeTool(
        sessionId,
        toolCall[1]!,
        toolCall[2] ? JSON.parse(toolCall[2]) : {},
      );
      await say({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: reply } });
      return { stopReason: 'end_turn' };
    }
    const write =
      command?.name === 'write-file' ? /^(\S+)( and commit| and lock)?$/.exec(command.args) : null;
    if (write) {
      const folder = sessionFolders.get(sessionId) ?? process.cwd();
      const path = write[1]!;
      mkdirSync(dirname(join(folder, path)), { recursive: true });
      writeFileSync(join(folder, path), `Written by the fake agent on turn ${turn}.\n`);
      if (write[2] === ' and lock') chmodSync(folder, 0o000);
      if (write[2] === ' and commit') {
        const git = (...args: string[]) =>
          execFileSync('git', args, { cwd: folder, stdio: 'ignore' });
        git('add', '--', path);
        git(
          '-c',
          'user.name=Fake agent',
          '-c',
          'user.email=fake@example.com',
          '-c',
          'commit.gpgsign=false',
          'commit',
          '--quiet',
          '-m',
          `Add ${path}`,
        );
      }
      await say({
        sessionUpdate: 'agent_message_chunk',
        content: {
          type: 'text',
          text: `Wrote ${path}${write[2] === ' and commit' ? ' and committed it' : ''}.`,
        },
      });
      return { stopReason: 'end_turn' };
    }
    const elicit = command?.name === 'elicit' ? /^(\w+)$/.exec(command.args) : null;
    if (elicit) {
      const colour = {
        type: 'string' as const,
        title: 'Colour',
        enum: ['red', 'blue'],
        ...(elicit[1] === 'default' ? { default: 'blue' } : {}),
      };
      const scope =
        elicit[1] === 'request'
          ? { requestId: 'r-1' }
          : { sessionId: elicit[1] === 'stray' ? 'nobody' : sessionId };
      const answer = await client.request(acp.methods.client.elicitation.create, {
        ...scope,
        mode: 'form',
        message: 'Which colour?',
        requestedSchema: {
          type: 'object',
          properties: elicit[1] === 'two' ? { colour, shade: colour } : { colour },
        },
      });
      await say({
        sessionUpdate: 'agent_message_chunk',
        content: { type: 'text', text: JSON.stringify(answer) },
      });
      return { stopReason: 'end_turn' };
    }
    if (command?.name === 'ask-run' || command?.name === 'ask-term') {
      const script = command.args;
      const answer = await client.request(acp.methods.client.session.requestPermission, {
        sessionId,
        toolCall: {
          toolCallId: `ask-${turn}`,
          title: `npm run ${script}`,
          kind: 'execute',
          rawInput: { command: 'npm', args: ['run', script] },
        },
        options: [
          { optionId: 'allow', name: 'Allow', kind: 'allow_once' },
          { optionId: 'reject', name: 'Reject', kind: 'reject_once' },
        ],
      });
      const allowed = answer.outcome.outcome === 'selected' && answer.outcome.optionId === 'allow';
      if (!allowed || command.name === 'ask-run') {
        await say({
          sessionUpdate: 'agent_message_chunk',
          content: { type: 'text', text: allowed ? 'Allowed.' : 'Skipped.' },
        });
        return { stopReason: 'end_turn' };
      }
    }
    const term =
      command?.name === 'term' || command?.name === 'ask-term'
        ? /^(\w+)$/.exec(command.args)
        : null;
    if (term) {
      const reply = await (async () => {
        try {
          const { terminalId } = await client.request(acp.methods.client.terminal.create, {
            sessionId,
            command: 'npm',
            args: ['run', term[1]!],
            env: [{ name: 'CI', value: '1' }],
            outputByteLimit: 1000,
          });
          await client.request(acp.methods.client.terminal.kill, { sessionId, terminalId });
          const exit = await client.request(acp.methods.client.terminal.waitForExit, {
            sessionId,
            terminalId,
          });
          const output = await client.request(acp.methods.client.terminal.output, {
            sessionId,
            terminalId,
          });
          await client.request(acp.methods.client.terminal.release, { sessionId, terminalId });
          return JSON.stringify({ terminalId, exit, output });
        } catch (error) {
          return `refused: ${error instanceof Error ? error.message : String(error)}`;
        }
      })();
      await say({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: reply } });
      return { stopReason: 'end_turn' };
    }
    if (text === '/compact') {
      contextUsed.set(sessionId, 50_000);
      await say({ sessionUpdate: 'usage_update', used: 50_000, size: CONTEXT_WINDOW });
      return { stopReason: 'end_turn' };
    }
    const grow = command?.name === 'grow-context' ? /^(\d+)?$/.exec(command.args) : null;
    if (grow) {
      cancelled.delete(sessionId);
      for (let step = 1; step <= Number(grow[1] ?? 10); step++) {
        const toolCallId = `grow-${turn}-${step}`;
        await say({
          sessionUpdate: 'tool_call',
          toolCallId,
          title: 'Read a file',
          kind: 'read',
          status: 'in_progress',
        });
        const used = (contextUsed.get(sessionId) ?? 0) + GROW_STEP;
        contextUsed.set(sessionId, used);
        await say({ sessionUpdate: 'usage_update', used, size: CONTEXT_WINDOW });
        await say({ sessionUpdate: 'tool_call_update', toolCallId, status: 'completed' });
        await sleep(20);
        if (cancelled.delete(sessionId)) return { stopReason: 'cancelled' };
      }
      await say({
        sessionUpdate: 'agent_message_chunk',
        content: { type: 'text', text: 'Grown.' },
      });
      return { stopReason: 'end_turn' };
    }
    if (command?.name === 'session-meta') {
      const meta = JSON.stringify(sessionMetas.get(sessionId) ?? null);
      await say({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: meta } });
      return { stopReason: 'end_turn' };
    }
    const fs = command?.name === 'fs' ? /^(read|write)$/.exec(command.args) : null;
    if (fs) {
      const path = join(process.cwd(), 'notes.txt');
      const asked =
        fs[1] === 'read'
          ? client.request(acp.methods.client.fs.readTextFile, { sessionId, path })
          : client.request(acp.methods.client.fs.writeTextFile, { sessionId, path, content: 'x' });
      await asked.catch(() => undefined);
      await say({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Done.' } });
      return { stopReason: 'end_turn' };
    }
    if (command?.name === 'full-context') {
      cancelled.delete(sessionId);
      await say({ sessionUpdate: 'usage_update', used: CONTEXT_WINDOW - 1, size: CONTEXT_WINDOW });
      await sleep(20);
      if (cancelled.delete(sessionId)) return { stopReason: 'cancelled' };
      await say({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Full.' } });
      return { stopReason: 'end_turn' };
    }
    if (command?.name === 'subagent') {
      await say({ sessionUpdate: 'subagent_update', sessionId: `${sessionId}-child` });
      return { stopReason: 'end_turn' };
    }
    if (command?.name === 'crash') process.exit(7);
    if (command?.name === 'stray') {
      const answer = await client.request(acp.methods.client.session.requestPermission, {
        sessionId: 'nobody',
        toolCall: { toolCallId: 'stray' },
        options: [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }],
      });
      await say({
        sessionUpdate: 'agent_message_chunk',
        content: { type: 'text', text: answer.outcome.outcome },
      });
      return { stopReason: 'end_turn' };
    }
    if (command?.name === 'late-update') {
      setTimeout(() => void say({ sessionUpdate: 'usage_update', used: 777, size: 1000 }), 100);
      return { stopReason: 'end_turn' };
    }
    if (command?.name === 'fail') throw acp.RequestError.internalError({}, 'The fake agent failed');
    if (command?.name === 'slow') {
      cancelled.delete(sessionId);
      while (!cancelled.has(sessionId)) await sleep(10);
      return { stopReason: 'cancelled' };
    }
    if (command?.name === 'permission') {
      await say({
        sessionUpdate: 'tool_call',
        toolCallId: 'tool-1',
        title: 'Run tests',
        kind: 'execute',
        status: 'pending',
      });
      const answer = await client.request(acp.methods.client.session.requestPermission, {
        sessionId,
        toolCall: { toolCallId: 'tool-1', title: 'Run tests', kind: 'execute' },
        options: [
          { optionId: 'allow', name: 'Allow', kind: 'allow_once' },
          { optionId: 'reject', name: 'Reject', kind: 'reject_once' },
        ],
      });
      const allowed = answer.outcome.outcome === 'selected' && answer.outcome.optionId === 'allow';
      await say({
        sessionUpdate: 'tool_call_update',
        toolCallId: 'tool-1',
        status: allowed ? 'completed' : 'failed',
      });
      await say({
        sessionUpdate: 'agent_message_chunk',
        content: { type: 'text', text: allowed ? 'Tests pass.' : 'Skipped.' },
      });
      return { stopReason: 'end_turn' };
    }
    if (command?.name === 'command-permission') {
      await client.request(acp.methods.client.session.requestPermission, {
        sessionId,
        toolCall: {
          toolCallId: 'tool-3',
          title: 'Publish',
          kind: 'execute',
          rawInput: { command: 'git push' },
        },
        options: [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }],
      });
      return { stopReason: 'end_turn' };
    }
    // As a harness does that shows a change as the call starts and then asks by its id alone.
    const shown = (newText: string) =>
      say({
        sessionUpdate: 'tool_call',
        toolCallId: 'tool-2',
        title: 'Edit files',
        kind: 'edit',
        status: 'pending',
        content: [{ type: 'diff', path: '/work/a.ts', oldText: 'a', newText }],
      });
    const askedById = () =>
      client.request(acp.methods.client.session.requestPermission, {
        sessionId,
        toolCall: { toolCallId: 'tool-2', kind: 'edit' },
        options: [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }],
      });
    if (command?.name === 'bare-permission' || command?.name === 'long-permission') {
      await shown(command.name === 'long-permission' ? 'b'.repeat(70_000) : 'b');
      await askedById();
      return { stopReason: 'end_turn' };
    }
    if (command?.name === 'report-change') {
      await shown('b');
      return { stopReason: 'end_turn' };
    }
    if (command?.name === 'ask-about-change') {
      await askedById();
      return { stopReason: 'end_turn' };
    }
    // A command it does not know, or one written wrong, fails loudly rather than being echoed as plain text.
    if (command && command.name !== 'refuse') {
      throw acp.RequestError.invalidParams(
        {},
        `Unknown fake agent command: ${command.name} ${command.args}`,
      );
    }
    const echo = [
      `turn ${turn}`,
      `mode ${sessionModes.get(sessionId)}`,
      `system ${systemPrompts.get(sessionId) ?? '-'}`,
      `prompt ${text}`,
    ].join(' | ');
    await streamUpdates(turn, say);
    await say({
      sessionUpdate: 'plan',
      entries: [{ content: 'Answer', status: 'completed', priority: 'medium' }],
    });
    await say({
      sessionUpdate: 'agent_message_chunk',
      content: { type: 'text', text: echo },
      messageId: `m-${turn}`,
    });
    await say({ sessionUpdate: 'usage_update', used: 100 * turn, size: 1000 });
    // What the turn cost, the way agents add it to the end of a turn: the first one writes the cache, later ones read it.
    const usage = {
      inputTokens: 40,
      outputTokens: 20,
      cachedReadTokens: turn === 1 ? 0 : 100 * (turn - 1),
      cachedWriteTokens: 50,
    };
    const stopReason: acp.StopReason = command?.name === 'refuse' ? 'refusal' : 'end_turn';
    const response = { stopReason, usage };
    await held();
    return response;
  })
  .connect(acp.ndJsonStream(Writable.toWeb(process.stdout), stdin));
