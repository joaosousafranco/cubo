import type * as acp from '@agentclientprotocol/sdk';
import { z } from 'zod';

import type {
  AgentActivity,
  FileDiff,
  NoticeSeverity,
  SelectOption,
  SessionControls,
} from '#shared/kernel/AgentActivity';
import type { SessionCommand } from '#shared/kernel/Compaction';
import type { HarnessSignIn, SignInState } from '#shared/kernel/HarnessSignIn';
import type { TurnTokens } from '#shared/kernel/Tokens';

import type { HarnessProbe } from '../../domain/models/harness/Harness';
import type { PermissionDecision } from '../../domain/models/task/PermissionPolicy';
import type { PermissionRequest } from '../../domain/models/task/Task';
import type { AgentTerminalOutput, AgentTerminalRun } from '../../domain/ports/AgentRuntime';

const MAX_DETAIL = 2000;

const count = z.number().nonnegative().catch(0);

/** The turn's token usage, an addition to ACP that agents may send with the end of a turn. */
const turnUsageSchema = z.object({
  usage: z.object({
    inputTokens: count,
    outputTokens: count,
    cachedReadTokens: count.nullish(),
    cachedWriteTokens: count.nullish(),
  }),
});

/** What a turn cost, read from its response when the agent reports it. */
export function tokensOf(response: unknown): TurnTokens | undefined {
  const parsed = turnUsageSchema.safeParse(response);
  if (!parsed.success) return undefined;
  const { inputTokens, outputTokens, cachedReadTokens, cachedWriteTokens } = parsed.data.usage;
  const cachedRead = cachedReadTokens ?? 0;
  const cachedWrite = cachedWriteTokens ?? 0;
  return {
    input: inputTokens,
    output: outputTokens,
    cachedRead,
    cachedWrite,
    total: inputTokens + outputTokens + cachedRead + cachedWrite,
  };
}

export type ControlTargets = {
  readonly modeConfigId?: string;
  readonly modelConfigId?: string;
  readonly effortConfigId?: string;
};

export function activitiesFromUpdate(update: acp.SessionUpdate): AgentActivity[] {
  switch (update.sessionUpdate) {
    case 'user_message_chunk':
      return messageFrom('user', update);
    case 'agent_message_chunk':
      return messageFrom('agent', update);
    case 'agent_thought_chunk':
      return messageFrom('thought', update);
    case 'tool_call':
    case 'tool_call_update':
      return [toolFrom(update)];
    case 'plan':
      return [
        { type: 'plan', items: update.entries.map(({ content, status, priority }) => ({ content, status, priority })) },
      ];
    case 'current_mode_update':
      return [{ type: 'controls', controls: { currentModeId: update.currentModeId } }];
    case 'config_option_update':
      return [{ type: 'controls', controls: configUpdate(update.configOptions) }];
    case 'session_info_update':
      return update.title ? [{ type: 'title', title: update.title }] : [];
    case 'usage_update':
      return [
        {
          type: 'usage',
          usage: { used: update.used, size: update.size, ...(update.cost ? { cost: update.cost } : {}) },
        },
      ];
    case 'notice':
      return [
        { type: 'notice', severity: severityOf(update.severity), text: joinText([update.title, update.description]) },
      ];
    case 'available_commands_update':
      return [
        {
          type: 'commands',
          commands: update.availableCommands.map(({ name, description }) => ({
            name,
            ...(description ? { description } : {}),
          })),
        },
      ];
    default:
      return [];
  }
}

export function controlsFrom(
  modes: acp.SessionModeState | null | undefined,
  configOptions: readonly acp.SessionConfigOption[] | null | undefined,
): SessionControls {
  const fromConfig = controlsFromConfig(configOptions ?? []);
  const sessionModes = modes
    ? { modes: modes.availableModes.map(optionOf), currentModeId: modes.currentModeId }
    : {
        modes: fromConfig.modes ?? [],
        ...(fromConfig.currentModeId ? { currentModeId: fromConfig.currentModeId } : {}),
      };
  return {
    ...sessionModes,
    models: fromConfig.models ?? [],
    ...(fromConfig.currentModelId ? { currentModelId: fromConfig.currentModelId } : {}),
    ...(fromConfig.efforts ? { efforts: fromConfig.efforts } : {}),
    ...(fromConfig.currentEffortId ? { currentEffortId: fromConfig.currentEffortId } : {}),
  };
}

export function controlTargets(configOptions: readonly acp.SessionConfigOption[] | null | undefined): ControlTargets {
  const mode = selectWithCategory(configOptions ?? [], 'mode');
  const model = selectWithCategory(configOptions ?? [], 'model');
  const effort = selectWithCategory(configOptions ?? [], EFFORT_CATEGORY);
  return {
    ...(mode ? { modeConfigId: mode.id } : {}),
    ...(model ? { modelConfigId: model.id } : {}),
    ...(effort ? { effortConfigId: effort.id } : {}),
  };
}

export function permissionRequestFrom(params: acp.RequestPermissionRequest): Omit<PermissionRequest, 'requestedAt'> {
  const { toolCall } = params;
  const detail = detailOf(toolCall);
  const paths = (toolCall.locations ?? []).map((location) => location.path);
  return {
    id: toolCall.toolCallId,
    title: toolCall.title ?? toolCall.name ?? 'Permission requested',
    options: params.options.map((option) => ({ id: option.optionId, name: option.name, kind: option.kind })),
    ...(toolCall.kind ? { toolKind: toolCall.kind } : {}),
    ...(detail ? { detail } : {}),
    ...(paths.length > 0 ? { paths } : {}),
  };
}

export function permissionResponseFrom(decision: PermissionDecision): acp.RequestPermissionResponse {
  return decision.outcome === 'selected'
    ? { outcome: { outcome: 'selected', optionId: decision.optionId } }
    : { outcome: { outcome: 'cancelled' } };
}

const DECLINE = 'office:decline';
const text = z.string().nullish();
const choiceForm = z.object({
  message: z.string(),
  mode: z.literal('form'),
  toolCallId: text,
  requestedSchema: z.object({ properties: z.record(z.string(), z.unknown()) }),
});
/** A field's `default` is the choice its form picks first: the office shows it as the one the agent recommends. */
const choiceField = z.union([
  z.object({
    type: z.literal('string'),
    title: text,
    description: text,
    default: z.unknown().optional(),
    enum: z.array(z.string()).min(1),
  }),
  z.object({
    type: z.literal('string'),
    title: text,
    description: text,
    default: z.unknown().optional(),
    oneOf: z.array(z.object({ const: z.string(), title: z.string() })).min(1),
  }),
  z.object({ type: z.literal('boolean'), title: text, description: text, default: z.unknown().optional() }),
]);

/** An agent's question the office shows as a card with a button per choice, and how a pick goes back as its answer. */
export type ElicitedQuestion = {
  readonly request: Omit<PermissionRequest, 'requestedAt'>;
  readonly answer: (decision: PermissionDecision) => acp.CreateElicitationResponse;
};

/**
 * An elicitation the office can show: a form asking for one choice (a list of values, or yes and no). A form with other
 * fields, or one that sends the user to a page, is declined, and the agent asks in its reply instead.
 */
export function elicitedQuestionFrom(params: acp.CreateElicitationRequest): ElicitedQuestion | undefined {
  const form = choiceForm.safeParse(params);
  if (!form.success) return undefined;
  const fields = Object.entries(form.data.requestedSchema.properties);
  if (fields.length !== 1) return undefined;
  const [name, schema] = fields[0]!;
  const field = choiceField.safeParse(schema);
  if (!field.success) return undefined;
  const choices: readonly { readonly label: string; readonly value: string | boolean }[] =
    field.data.type === 'boolean'
      ? [
          { label: 'Yes', value: true },
          { label: 'No', value: false },
        ]
      : 'enum' in field.data
        ? field.data.enum.map((value) => ({ label: value, value }))
        : field.data.oneOf.map((option) => ({ label: option.title, value: option.const }));
  const detail = [field.data.title, field.data.description].filter(Boolean).join(': ');
  const recommended = choices.findIndex((choice) => choice.value === field.data.default);
  return {
    request: {
      id: form.data.toolCallId ?? `question:${name}`,
      title: form.data.message,
      question: true,
      options: [
        ...choices.map((choice, index) => ({
          id: `choice:${index}`,
          name: choice.label,
          kind: 'allow_once' as const,
          ...(index === recommended ? { recommended: true } : {}),
        })),
        { id: DECLINE, name: 'Decline', kind: 'reject_once' },
      ],
      ...(detail ? { detail } : {}),
    },
    answer: (decision) => {
      if (decision.outcome === 'cancelled') return { action: 'cancel' };
      const choice = choices[Number(decision.optionId.replace('choice:', ''))];
      return choice ? { action: 'accept', content: { [name]: choice.value } } : { action: 'decline' };
    },
  };
}

/** A command an agent asks to run, as the office takes it. */
export function terminalRunFrom(params: acp.CreateTerminalRequest): AgentTerminalRun {
  return {
    command: params.command,
    args: params.args ?? [],
    env: Object.fromEntries((params.env ?? []).map(({ name, value }) => [name, value])),
    ...(params.cwd ? { cwd: params.cwd } : {}),
    ...(params.outputByteLimit ? { outputByteLimit: params.outputByteLimit } : {}),
  };
}

/** What a terminal printed, as the protocol tells it: the exit status only once it has ended. */
export function terminalOutputFrom(output: AgentTerminalOutput): acp.TerminalOutputResponse {
  return {
    output: output.output,
    truncated: output.truncated,
    ...(output.exited ? { exitStatus: { exitCode: output.exitCode ?? null } } : {}),
  };
}

const SIGN_IN_STATES: ReadonlyMap<string, SignInState> = new Map([
  ['authenticated', 'signedIn'],
  ['unauthenticated', 'signedOut'],
  ['not_required', 'notNeeded'],
]);

/** What the agent says of who is signed in: each account's label and name, never its address. */
export function signInFrom(status: acp.AuthStatusResponse | undefined, canSignOut: boolean): HarnessSignIn {
  return {
    state: SIGN_IN_STATES.get(status?.state ?? '') ?? 'unknown',
    accounts: (status?.accounts ?? []).map((account) => ({
      label: account.label,
      ...(account.name ? { name: account.name } : {}),
      active: account.active === true,
    })),
    canSignOut,
  };
}

export function probeFrom(
  init: acp.InitializeResponse,
  session: acp.NewSessionResponse | undefined,
  needsSignIn: boolean,
  commands: readonly SessionCommand[] = [],
): Omit<HarnessProbe, 'probedAt'> {
  const controls = session ? controlsFrom(session.modes, session.configOptions) : { modes: [], models: [] };
  const capabilities = init.agentCapabilities;
  return {
    agentName: init.agentInfo?.title ?? init.agentInfo?.name ?? 'ACP agent',
    ...(init.agentInfo?.version ? { agentVersion: init.agentInfo.version } : {}),
    models: controls.models,
    ...(controls.efforts ? { efforts: controls.efforts } : {}),
    modes: controls.modes,
    authMethods: (init.authMethods ?? []).map(({ id, name, description }) => ({
      id,
      name,
      ...(description ? { description } : {}),
    })),
    supportsResume: Boolean(capabilities?.loadSession || capabilities?.sessionCapabilities?.resume),
    needsSignIn,
    ...(commands.length > 0 ? { commands } : {}),
  };
}

function messageFrom(role: 'agent' | 'thought' | 'user', chunk: acp.ContentChunk): AgentActivity[] {
  const text = textOf(chunk.content);
  if (!text) return [];
  return [{ type: 'message', role, text, ...(chunk.messageId ? { messageId: chunk.messageId } : {}) }];
}

function toolFrom(update: acp.ToolCall | acp.ToolCallUpdate): AgentActivity {
  const content = update.content ?? undefined;
  const output = content ? joinText(content.map((item) => (item.type === 'content' ? textOf(item.content) : ''))) : '';
  const diffs = content?.flatMap((item): FileDiff[] =>
    item.type === 'diff'
      ? [{ path: item.path, newText: item.newText, ...(item.oldText != null ? { oldText: item.oldText } : {}) }]
      : [],
  );
  return {
    type: 'tool',
    toolCallId: update.toolCallId,
    ...(update.title ? { title: update.title } : {}),
    ...(update.kind ? { kind: update.kind } : {}),
    ...(update.status ? { status: update.status } : {}),
    ...(output ? { output } : {}),
    ...(diffs?.length ? { diffs } : {}),
    ...(update.locations ? { locations: update.locations.map((location) => location.path) } : {}),
  };
}

function controlsFromConfig(configOptions: readonly acp.SessionConfigOption[]): Partial<SessionControls> {
  const mode = selectWithCategory(configOptions, 'mode');
  const model = selectWithCategory(configOptions, 'model');
  const effort = selectWithCategory(configOptions, EFFORT_CATEGORY);
  return {
    ...(mode ? { modes: flatten(mode.options), currentModeId: mode.currentValue } : {}),
    ...(model ? { models: flatten(model.options), currentModelId: model.currentValue } : {}),
    ...(effort ? { efforts: flatten(effort.options), currentEffortId: effort.currentValue } : {}),
  };
}

/** A config change: a model with no effort option has no efforts, so the old model's levels go. */
function configUpdate(configOptions: readonly acp.SessionConfigOption[]): Partial<SessionControls> {
  const controls = controlsFromConfig(configOptions);
  return controls.models && !controls.efforts ? { ...controls, efforts: [] } : controls;
}

/** ACP's category for the option that sets how hard the agent thinks: its effort. */
const EFFORT_CATEGORY = 'thought_level';

type SelectConfig = Extract<acp.SessionConfigOption, { type: 'select' }>;

function selectWithCategory(
  configOptions: readonly acp.SessionConfigOption[],
  category: string,
): SelectConfig | undefined {
  return configOptions.find(
    (option): option is SelectConfig => option.type === 'select' && option.category === category,
  );
}

function flatten(options: acp.SessionConfigSelectOptions): SelectOption[] {
  return options
    .flatMap((option) => ('group' in option ? option.options : [option]))
    .map((option) => optionOf({ id: option.value, name: option.name, description: option.description }));
}

function optionOf(mode: { id: string; name: string; description?: string | null }): SelectOption {
  return { id: mode.id, name: mode.name, ...(mode.description ? { description: mode.description } : {}) };
}

function textOf(block: acp.ContentBlock): string {
  switch (block.type) {
    case 'text':
      return block.text;
    case 'resource_link':
      return `[${block.name}](${block.uri})`;
    default:
      return '';
  }
}

function detailOf(toolCall: acp.ToolCallUpdate): string {
  const text = joinText((toolCall.content ?? []).map((item) => (item.type === 'content' ? textOf(item.content) : '')));
  const raw = text || (toolCall.rawInput === undefined ? '' : JSON.stringify(toolCall.rawInput, null, 2));
  return raw.length <= MAX_DETAIL ? raw : `${raw.slice(0, MAX_DETAIL - 1)}…`;
}

function severityOf(severity: string): NoticeSeverity {
  return severity === 'warning' || severity === 'error' ? severity : 'info';
}

function joinText(parts: readonly (string | null | undefined)[]): string {
  return parts.filter((part): part is string => Boolean(part)).join('\n');
}
