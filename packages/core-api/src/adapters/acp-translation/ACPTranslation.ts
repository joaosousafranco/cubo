import type * as acp from '@agentclientprotocol/sdk';
import type {
  AgentActivity,
  FileDiff,
  NoticeSeverity,
  SelectOption,
  SessionControls,
} from '@cubo/contract/kernel/AgentActivity';
import type { SessionCommand } from '@cubo/contract/kernel/Compaction';
import type { HarnessSignIn, SignInState } from '@cubo/contract/kernel/HarnessSignIn';
import { QUESTION_DECLINE } from '@cubo/contract/kernel/Questions';
import type { TurnTokens } from '@cubo/contract/kernel/Tokens';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { HarnessProbe } from '../../domain/models/Harness';
import type { PermissionDecision } from '../../domain/models/PermissionPolicy';
import type { ReviewInput } from '../../domain/models/ReviewInput';
import {
  ARGUMENT_KEYS,
  DESCRIPTION_KEYS,
  DESTINATION_KEYS,
  MOVE_DESTINATION_KEYS,
  PATH_KEYS,
  TIMEOUT_KEYS,
} from '../../domain/models/RuleReviewPolicy';
import type { AgentPermissionRequest, AskedCommand, CommandWords } from '../../domain/models/Task';
import type { AgentTerminalOutput, AgentTerminalRun } from '../../domain/ports/AgentRuntime';
import { NestedInput } from '../acp-nested-input/NestedInput';
import type { CompletedCall } from '../acp-tool-calls/ACPToolCalls';

const MAX_DETAIL = 2000;
/** A tool's input whose compact writing is shorter than this is indented on the card; a longer one is one line. */
const INDENTED_BELOW = 20_000;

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

export type ControlTargets = {
  readonly modeConfigId?: string;
  readonly modelConfigId?: string;
  readonly effortConfigId?: string;
};

const text = z.string().nullish();

const inputRecord = z.record(z.string(), z.unknown());

/** What is left to read of a value's words: a value, or the place of a key to drop if nothing followed it. */
type Unread = { readonly value: unknown; readonly key?: string } | { readonly keyAt: number };

const commandText = z.string().min(1);
/** A command as a harness sends it: a text, or a list of words. */
const commandValue = z
  .union([z.string(), z.array(z.string()).transform((words) => words.join(' '))])
  .pipe(commandText);

const wordList = z.array(z.string());
const namedValues = z.union([
  z.record(z.string(), z.string()),
  z
    .array(z.object({ name: z.string(), value: z.string() }))
    .transform((list) => Object.fromEntries(list.map(({ name, value }) => [name, value]))),
]);
/** A tool input that names a command a terminal could start: arguments under any other name are not read. */
const askedInput = z.object({
  command: z.union([z.string().min(1), z.tuple([z.string().min(1)], z.string())]),
  args: wordList.optional(),
  cwd: z.string().optional(),
  env: namedValues.optional(),
  arguments: z.undefined().optional(),
  argv: z.undefined().optional(),
  flags: z.undefined().optional(),
  options: z.undefined().optional(),
  subcommand: z.undefined().optional(),
});

/** What an editor tool sends as its `command`, and where it carries the text of the file. */
const EDITOR_VERBS: ReadonlySet<unknown> = new Set([
  'view',
  'create',
  'write',
  'str_replace',
  'insert',
  'undo_edit',
]);
const EDITOR_TEXT_KEYS = ['file_text', 'content', 'old_str', 'new_str', 'insert_text'];

/** How codex-acp starts the title of a search or a read: it says what the command does, not what it runs. */
const SEARCH_AND_READ_LABELS = ["Search for '", "Search in '", "Read file '", "List files in '"];

const claudeMeta = z.object({ claudeCode: z.object({ toolName: z.string() }) });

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
  z.object({
    type: z.literal('boolean'),
    title: text,
    description: text,
    default: z.unknown().optional(),
  }),
]);

/** An agent's question the office shows as a card with a button per choice, and how a pick goes back as its answer. */
export type ElicitedQuestion = {
  readonly request: AgentPermissionRequest;
  readonly answer: (decision: PermissionDecision) => acp.CreateElicitationResponse;
};

const SIGN_IN_STATES: ReadonlyMap<string, SignInState> = new Map([
  ['authenticated', 'signedIn'],
  ['unauthenticated', 'signedOut'],
  ['not_required', 'notNeeded'],
]);

/** ACP's category for the option that sets how hard the agent thinks: its effort. */
const EFFORT_CATEGORY = 'thought_level';

type SelectConfig = Extract<acp.SessionConfigOption, { type: 'select' }>;

/** Translates between the Agent Client Protocol and the office's own models, both ways. */
@Injectable()
export class ACPTranslation {
  protected readonly platform: NodeJS.Platform = process.platform;

  /** What a turn cost, read from its response when the agent reports it. */
  tokensOf(response: unknown): TurnTokens | undefined {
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

  activitiesFromUpdate(update: acp.SessionUpdate): AgentActivity[] {
    switch (update.sessionUpdate) {
      case 'user_message_chunk':
        return this.messageFrom('user', update);
      case 'agent_message_chunk':
        return this.messageFrom('agent', update);
      case 'agent_thought_chunk':
        return this.messageFrom('thought', update);
      case 'tool_call':
      case 'tool_call_update':
        return [this.toolFrom(update)];
      case 'plan':
        return [
          {
            type: 'plan',
            items: update.entries.map(({ content, status, priority }) => ({
              content,
              status,
              priority,
            })),
          },
        ];
      case 'current_mode_update':
        return [{ type: 'controls', controls: { currentModeId: update.currentModeId } }];
      case 'config_option_update':
        return [{ type: 'controls', controls: this.configUpdate(update.configOptions) }];
      case 'session_info_update':
        return update.title ? [{ type: 'title', title: update.title }] : [];
      case 'usage_update':
        return [
          {
            type: 'usage',
            usage: {
              used: update.used,
              size: update.size,
              ...(update.cost ? { cost: update.cost } : {}),
            },
          },
        ];
      case 'notice':
        return [
          {
            type: 'notice',
            severity: this.severityOf(update.severity),
            text: this.joinText([update.title, update.description]),
          },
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

  controlsFrom(
    modes: acp.SessionModeState | null | undefined,
    configOptions: readonly acp.SessionConfigOption[] | null | undefined,
  ): SessionControls {
    const fromConfig = this.controlsFromConfig(configOptions ?? []);
    const sessionModes = modes
      ? {
          modes: modes.availableModes.map((mode) => this.optionOf(mode)),
          currentModeId: modes.currentModeId,
        }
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

  controlTargets(
    configOptions: readonly acp.SessionConfigOption[] | null | undefined,
  ): ControlTargets {
    const mode = this.selectWithCategory(configOptions ?? [], 'mode');
    const model = this.selectWithCategory(configOptions ?? [], 'model');
    const effort = this.selectWithCategory(configOptions ?? [], EFFORT_CATEGORY);
    return {
      ...(mode ? { modeConfigId: mode.id } : {}),
      ...(model ? { modelConfigId: model.id } : {}),
      ...(effort ? { effortConfigId: effort.id } : {}),
    };
  }

  /**
   * The request as the office takes it, filled in from the call's earlier reports where they add to what it says itself.
   * The words it was asked with stay beside the filled ones, and a reported kind is never taken for its own. A limit
   * never reads less for it: a request that named no command is read by its title and detail, which stay read.
   */
  permissionRequestFrom(
    params: acp.RequestPermissionRequest,
    completed: CompletedCall = { toolCall: params.toolCall },
  ): AgentPermissionRequest {
    const { toolCall: filled, reportedKind, tooLong } = completed;
    const asked = this.requestFrom(params.toolCall, params.options, reportedKind);
    const full =
      filled === params.toolCall ? asked : this.requestFrom(filled, params.options, reportedKind);
    const changed = asked.title !== full.title || asked.detail !== full.detail;
    const read = `${asked.title}\n${asked.detail ?? ''}`;
    const unchanged = full.command === undefined && read === `${full.title}\n${full.detail ?? ''}`;
    const context =
      asked.command !== undefined || unchanged
        ? full.commandContext
        : [...(full.commandContext ?? []), read];
    const unsearched =
      new NestedInput(filled.rawInput).tooDeep() ||
      this.namesUnread(full.toolKind ?? reportedKind, filled.rawInput);
    return {
      ...full,
      ...(context === undefined ? {} : { commandContext: context }),
      ...(changed
        ? {
            asAsked: {
              title: asked.title,
              ...(asked.detail === undefined ? {} : { detail: asked.detail }),
            },
          }
        : {}),
      ...(reportedKind ? { reportedKind } : {}),
      ...(tooLong || unsearched ? { partlyUnread: true as const } : {}),
    };
  }

  private requestFrom(
    toolCall: acp.ToolCallUpdate,
    options: readonly acp.PermissionOption[],
    reportedKind?: acp.ToolKind,
  ): AgentPermissionRequest {
    const text = this.textFrom(toolCall);
    const { detail, detailCut } = this.onCard(text);
    const paths = this.pathsOf(toolCall);
    const locations = (toolCall.locations ?? []).map((location) => location.path);
    const destinationKeys =
      (toolCall.kind ?? reportedKind) === 'move'
        ? [...DESTINATION_KEYS, ...MOVE_DESTINATION_KEYS]
        : DESTINATION_KEYS;
    const destinations = this.namedUnder(destinationKeys, toolCall);
    return {
      id: toolCall.toolCallId,
      title: toolCall.title ?? toolCall.name ?? 'Permission requested',
      options: options.map((option) => ({
        id: option.optionId,
        name: option.name,
        kind: option.kind,
      })),
      ...(toolCall.kind ? { toolKind: toolCall.kind } : {}),
      ...(detail ? { detail } : {}),
      ...(detailCut === undefined ? {} : { detailCut, wholeDetail: text }),
      ...(paths.length > 0 ? { paths } : {}),
      ...(paths.length > 0 && locations.length === 0 ? { unlocated: true as const } : {}),
      ...(locations.length > 0 ? { locations } : {}),
      ...(destinations.length > 0 ? { destinations } : {}),
      ...this.withLineRead(this.commandWordsOf(toolCall), toolCall, detailCut),
      ...this.commandPartsOf(toolCall),
      ...this.startsOf(toolCall, detail),
    };
  }

  /**
   * Every file a request names: its locations, its changes and the paths in its input. Not every harness gives locations,
   * and a limit on paths reads all of these.
   */
  private pathsOf(toolCall: acp.ToolCallUpdate): readonly string[] {
    const { locations, content } = toolCall;
    const paths = [
      ...(locations ?? []).map((location) => location.path),
      ...(content ?? []).flatMap((item) => (item.type === 'diff' ? [item.path] : [])),
      ...this.namedUnder(PATH_KEYS, toolCall),
    ];
    return [...new Set(paths)];
  }

  /**
   * The paths the input gives under these keys, one or a list of them: at its top, however large it is, and inside its
   * lists and objects as far as they are searched.
   */
  private namedUnder(keys: readonly string[], { rawInput }: acp.ToolCallUpdate): readonly string[] {
    const record = inputRecord.safeParse(rawInput);
    const top = record.success ? keys.flatMap((key) => [record.data[key]].flat()) : [];
    const named = [...top, ...new NestedInput(rawInput).under(keys)].filter(
      (path): path is string => typeof path === 'string' && path !== '',
    );
    return [...new Set(named)];
  }

  /**
   * Whether what may be an edit holds more than is searched for the files it names, so some file it touches may be
   * missed.
   */
  private namesUnread(kind: acp.ToolKind | null | undefined, rawInput: unknown): boolean {
    const edits =
      !kind || kind === 'other' || kind === 'edit' || kind === 'delete' || kind === 'move';
    return edits && new NestedInput(rawInput).tooMany();
  }

  /** The command and its arguments as words still apart, for the dial: a list keeps its own. */
  private commandPartsOf({ rawInput }: acp.ToolCallUpdate): Pick<CommandWords, 'commandParts'> {
    const record = inputRecord.safeParse(rawInput);
    if (!record.success) return {};
    const values = record.data;
    const key = this.commandKeyIn(values);
    if (key === undefined) return {};
    const listed = wordList.safeParse(values[key]);
    const head = listed.success ? listed.data : [commandValue.parse(values[key])];
    const tails = this.argumentsIn(values, key);
    const parts = (tails.length > 0 ? tails : [[]]).map((tail) => [...head, ...tail]);
    // Each field alone and all of them in the order sent are often the same words.
    return {
      commandParts: [...new Map(parts.map((words) => [JSON.stringify(words), words])).values()],
    };
  }

  private commandKeyIn(values: Readonly<Record<string, unknown>>): string | undefined {
    return ['command', 'cmd'].find((field) => commandValue.safeParse(values[field]).success);
  }

  /**
   * The command a request names, apart from its arguments, folder and environment, as a terminal would be asked to start
   * it. Nothing where the input holds any of these in a way that cannot be told apart, or where the card does not show
   * it all, so that start is asked about.
   */
  private startsOf(
    { rawInput, title }: acp.ToolCallUpdate,
    detail: string,
  ): { readonly starts?: AskedCommand } {
    const parsed = askedInput.safeParse(rawInput);
    if (!parsed.success || new NestedInput(rawInput).tooDeep()) return {};
    const { command, args, cwd, env } = parsed.data;
    if (Array.isArray(command) && args) return {};
    const [first, ...rest] = Array.isArray(command) ? command : [command, ...(args ?? [])];
    // The input written out uncut shows all of it; otherwise the card's title or its whole text must be the line, with
    // nothing else to hide.
    const line = [first, ...rest].join(' ');
    const shown =
      detail === this.writtenOut(rawInput) ||
      (cwd === undefined &&
        env === undefined &&
        [title ?? '', detail].some((text) => this.unquoted(text) === line));
    if (!shown) return {};
    return {
      starts: {
        command: first,
        args: rest,
        ...(cwd === undefined ? {} : { cwd }),
        ...(env === undefined ? {} : { env }),
      },
    };
  }

  /** A card's title or text without the backticks a harness may write a command in. */
  private unquoted(text: string): string {
    const line = text.trim();
    return line.length > 1 && line.startsWith('`') && line.endsWith('`') ? line.slice(1, -1) : line;
  }

  /** The whole of what a request would do, nothing cut, for the rule reviewer alone. */
  reviewInputFrom({ toolCall }: acp.RequestPermissionRequest): ReviewInput {
    const { title, name, rawInput, content, locations, _meta } = toolCall;
    const tool = claudeMeta.safeParse(_meta).data?.claudeCode.toolName ?? name;
    // Input nested too deeply is not written out for the reviewer, and what was not read is never judged.
    const deep = new NestedInput(rawInput).tooDeep();
    return {
      title: title ?? name ?? 'Permission requested',
      ...(tool ? { tool } : {}),
      ...(rawInput === undefined || rawInput === null || deep ? {} : { input: rawInput }),
      ...(deep ? { unread: true as const } : {}),
      ...(content?.length ? { content } : {}),
      ...(locations?.length ? { locations } : {}),
    };
  }

  /**
   * What the request would run, for the limits to read: the command in its input, the command with its arguments, and
   * every other value there but the description and an editor's file text, with the title when it says something else.
   */
  private commandWordsOf(toolCall: acp.ToolCallUpdate): CommandWords {
    const { rawInput, title, name, _meta } = toolCall;
    if (rawInput === undefined || rawInput === null) return {};
    const shell = claudeMeta.safeParse(_meta).data?.claudeCode.toolName ?? name;
    const record = inputRecord.safeParse(rawInput);
    const values = record.success ? record.data : { input: rawInput };
    const key = this.commandKeyIn(values);
    const command = key === undefined ? undefined : commandValue.parse(values[key]);
    const listed = key !== undefined && Array.isArray(values[key]);
    const skipped = this.editsAFile(values)
      ? [...DESCRIPTION_KEYS, ...EDITOR_TEXT_KEYS]
      : DESCRIPTION_KEYS;
    const described = DESCRIPTION_KEYS.map((field) => values[field]);
    const others = Object.entries(values)
      .filter(([field]) => field !== key && !skipped.includes(field))
      .map(([, value]) => this.writtenAs(value));
    const titled = title && title !== command && !described.includes(title) ? title : undefined;
    const label =
      titled !== undefined &&
      command !== undefined &&
      !listed &&
      !this.hasArguments(values) &&
      SEARCH_AND_READ_LABELS.some((start) => titled.startsWith(start))
        ? titled
        : undefined;
    const wholes = command === undefined ? [] : this.joinedTo(command, key, values);
    const caretless = command === undefined ? [] : this.withoutCarets([command, ...wholes]);
    const context = [
      label === undefined ? titled : undefined,
      ...wholes,
      ...others,
      ...caretless,
    ].filter((text): text is string => Boolean(text));
    return {
      ...(command === undefined ? {} : { command }),
      ...(context.length > 0 ? { commandContext: context } : {}),
      ...(label === undefined ? {} : { commandLabel: label }),
      ...(caretless.length > 0 ? { caretless } : {}),
      ...(command !== undefined && (listed || this.quotesOtherwise(shell))
        ? { otherShell: true }
        : {}),
    };
  }

  /** Whether the input is an editor tool's: one of its verbs and the path of a file, with no arguments to run. */
  private editsAFile(values: Readonly<Record<string, unknown>>): boolean {
    const { command, path } = values;
    return !this.hasArguments(values) && typeof path === 'string' && EDITOR_VERBS.has(command);
  }

  private hasArguments(values: Readonly<Record<string, unknown>>): boolean {
    return ARGUMENT_KEYS.some((field) => this.wordsIn(values[field]).length > 0);
  }

  /**
   * The command followed by the words of each field of arguments, and by the words of every field in the order sent,
   * the command's own and the descriptions apart. Nothing where no field holds arguments.
   */
  private joinedTo(
    command: string,
    commandKey: string | undefined,
    values: Readonly<Record<string, unknown>>,
  ): readonly string[] {
    const wholes = this.argumentsIn(values, commandKey).map((words) =>
      [command, ...words].join(' '),
    );
    return [...new Set(wholes)];
  }

  /**
   * The words of each field of arguments, and those of every field in the order sent, the command's own and the
   * descriptions apart. Nothing where no field holds arguments.
   */
  private argumentsIn(
    values: Readonly<Record<string, unknown>>,
    commandKey: string | undefined,
  ): readonly (readonly string[])[] {
    if (!this.hasArguments(values)) return [];
    const each = ARGUMENT_KEYS.map((field) => this.wordsIn(values[field]));
    const sent = Object.entries(values)
      .filter(([field]) => field !== commandKey && !DESCRIPTION_KEYS.includes(field))
      .flatMap(([, value]) => this.wordsIn(value));
    return [...each, sent].filter((words) => words.length > 0);
  }

  /**
   * The words a value holds at every depth: a text, a number or a boolean itself, an object each key that has words
   * followed by them. Read with a list of what is left, so that nesting cannot exhaust the stack.
   */
  private wordsIn(value: unknown): readonly string[] {
    const words: string[] = [];
    const left: Unread[] = [{ value }];
    for (let next = left.pop(); next !== undefined; next = left.pop()) {
      if ('keyAt' in next) {
        if (words.length === next.keyAt + 1) words.pop();
        continue;
      }
      const { key, value: held } = next;
      if (key !== undefined) {
        if (typeof held === 'number' && TIMEOUT_KEYS.includes(key)) continue;
        left.push({ keyAt: words.length });
        words.push(key);
      }
      if (held === undefined || held === null || held === '') continue;
      if (Array.isArray(held)) {
        for (const item of held.toReversed()) left.push({ value: item });
      } else if (typeof held === 'object') {
        for (const [name, inner] of Object.entries(held).toReversed()) {
          left.push({ key: name, value: inner });
        }
      } else {
        words.push(String(held));
      }
    }
    return words;
  }

  /**
   * On Windows a command goes through `cmd.exe`, which takes `^` off it: each line that holds one is also read without
   * them. More text to match, so it can only refuse more.
   */
  private withoutCarets(lines: readonly string[]): readonly string[] {
    if (this.platform !== 'win32') return [];
    return lines.filter((line) => line.includes('^')).map((line) => line.replaceAll('^', ''));
  }

  /** A value as text: written out, or by its keys and values alone when it is nested too deeply for that. */
  private writtenAs(value: unknown): string {
    if (typeof value === 'string') return value;
    const nested = new NestedInput(value);
    return nested.tooDeep() ? nested.words().join(' ') : JSON.stringify(value);
  }

  /**
   * A tool's input as text: indented, so that it can be read, while it is small and shallow. Otherwise on one line, its
   * parts apart: indentation grows with the square of the nesting. Every line break of a written text is one the writing
   * made, as those of a string are escaped.
   */
  private writtenOut(value: unknown): string {
    const nested = new NestedInput(value);
    if (nested.tooDeep()) return nested.words().join(' ');
    return JSON.stringify(value).length < INDENTED_BELOW
      ? JSON.stringify(value, null, 2)
      : this.onOneLine(value);
  }

  private onOneLine(value: unknown): string {
    return JSON.stringify(value, null, 1).replace(/\n */g, ' ');
  }

  /**
   * Indentation takes room on the card. Where that cut a request that names no command, its limits also read what the
   * card would have held of the input on one line.
   */
  private withLineRead(
    words: CommandWords,
    { title, rawInput }: acp.ToolCallUpdate,
    detailCut: number | undefined,
  ): CommandWords {
    if (words.command !== undefined || detailCut === undefined) return words;
    if (rawInput === undefined || new NestedInput(rawInput).tooDeep()) return words;
    const line = `${title ?? ''}\n${this.onOneLine(rawInput).slice(0, MAX_DETAIL)}`;
    return { ...words, commandContext: [...(words.commandContext ?? []), line] };
  }

  /** Whether the shell that runs a command quotes otherwise than a POSIX one: PowerShell, and any on Windows. */
  private quotesOtherwise(tool: string | null | undefined): boolean {
    return this.platform === 'win32' || /^(?:powershell|pwsh)$/i.test(tool ?? '');
  }

  /** An id two of the request's options share names neither, so the request is cancelled instead. */
  permissionResponseFrom(
    decision: PermissionDecision,
    offered: readonly acp.PermissionOption[],
  ): acp.RequestPermissionResponse {
    return decision.outcome === 'selected' &&
      offered.filter(({ optionId }) => optionId === decision.optionId).length < 2
      ? { outcome: { outcome: 'selected', optionId: decision.optionId } }
      : { outcome: { outcome: 'cancelled' } };
  }

  /**
   * An elicitation the office can show: a form asking for one choice (a list of values, or yes and no). A form with other
   * fields, or one that sends the user to a page, is declined, and the agent asks in its reply instead.
   */
  elicitedQuestionFrom(params: acp.CreateElicitationRequest): ElicitedQuestion | undefined {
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
          { id: QUESTION_DECLINE, name: 'Decline', kind: 'reject_once' },
        ],
        ...(detail ? { detail } : {}),
      },
      answer: (decision) => {
        if (decision.outcome === 'cancelled') return { action: 'cancel' };
        const choice = choices[Number(decision.optionId.replace('choice:', ''))];
        return choice
          ? { action: 'accept', content: { [name]: choice.value } }
          : { action: 'decline' };
      },
    };
  }

  /**
   * A command an agent asks to run, as the office takes it. The limits read it as they would read a permission request
   * whose input names the same command and arguments.
   */
  terminalRunFrom(params: acp.CreateTerminalRequest): AgentTerminalRun {
    const { command, args = [] } = params;
    const words = this.commandWordsOf({
      toolCallId: '',
      rawInput: args.length > 0 ? { command, args } : { command },
    });
    return {
      command,
      args,
      words,
      env: Object.fromEntries((params.env ?? []).map(({ name, value }) => [name, value])),
      ...(params.cwd ? { cwd: params.cwd } : {}),
      ...(params.outputByteLimit ? { outputByteLimit: params.outputByteLimit } : {}),
    };
  }

  /** What a terminal printed, as the protocol tells it: the exit status only once it has ended. */
  terminalOutputFrom(output: AgentTerminalOutput): acp.TerminalOutputResponse {
    return {
      output: output.output,
      truncated: output.truncated,
      ...(output.exited ? { exitStatus: { exitCode: output.exitCode ?? null } } : {}),
    };
  }

  /** What the agent says of who is signed in: each account's label and name, never its address. */
  signInFrom(status: acp.AuthStatusResponse | undefined, canSignOut: boolean): HarnessSignIn {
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

  probeFrom(
    init: acp.InitializeResponse,
    session: acp.NewSessionResponse | undefined,
    needsSignIn: boolean,
    commands: readonly SessionCommand[] = [],
  ): Omit<HarnessProbe, 'probedAt'> {
    const controls = session
      ? this.controlsFrom(session.modes, session.configOptions)
      : { modes: [], models: [] };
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
      supportsResume: Boolean(
        capabilities?.loadSession || capabilities?.sessionCapabilities?.resume,
      ),
      needsSignIn,
      ...(commands.length > 0 ? { commands } : {}),
    };
  }

  private messageFrom(
    role: 'agent' | 'thought' | 'user',
    chunk: acp.ContentChunk,
  ): AgentActivity[] {
    const text = this.textOf(chunk.content);
    if (!text) return [];
    return [
      { type: 'message', role, text, ...(chunk.messageId ? { messageId: chunk.messageId } : {}) },
    ];
  }

  private toolFrom(update: acp.ToolCall | acp.ToolCallUpdate): AgentActivity {
    const content = update.content ?? undefined;
    const output = content
      ? this.joinText(
          content.map((item) => (item.type === 'content' ? this.textOf(item.content) : '')),
        )
      : '';
    const diffs = content?.flatMap((item): FileDiff[] =>
      item.type === 'diff'
        ? [
            {
              path: item.path,
              newText: item.newText,
              ...(item.oldText != null ? { oldText: item.oldText } : {}),
            },
          ]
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

  private controlsFromConfig(
    configOptions: readonly acp.SessionConfigOption[],
  ): Partial<SessionControls> {
    const mode = this.selectWithCategory(configOptions, 'mode');
    const model = this.selectWithCategory(configOptions, 'model');
    const effort = this.selectWithCategory(configOptions, EFFORT_CATEGORY);
    return {
      ...(mode ? { modes: this.flatten(mode.options), currentModeId: mode.currentValue } : {}),
      ...(model ? { models: this.flatten(model.options), currentModelId: model.currentValue } : {}),
      ...(effort
        ? { efforts: this.flatten(effort.options), currentEffortId: effort.currentValue }
        : {}),
    };
  }

  /** A config change: a model with no effort option has no efforts, so the old model's levels go. */
  private configUpdate(
    configOptions: readonly acp.SessionConfigOption[],
  ): Partial<SessionControls> {
    const controls = this.controlsFromConfig(configOptions);
    return controls.models && !controls.efforts ? { ...controls, efforts: [] } : controls;
  }

  private selectWithCategory(
    configOptions: readonly acp.SessionConfigOption[],
    category: string,
  ): SelectConfig | undefined {
    return configOptions.find(
      (option): option is SelectConfig => option.type === 'select' && option.category === category,
    );
  }

  private flatten(options: acp.SessionConfigSelectOptions): SelectOption[] {
    return options
      .flatMap((option) => ('group' in option ? option.options : [option]))
      .map((option) =>
        this.optionOf({ id: option.value, name: option.name, description: option.description }),
      );
  }

  private optionOf(mode: { id: string; name: string; description?: string | null }): SelectOption {
    return {
      id: mode.id,
      name: mode.name,
      ...(mode.description ? { description: mode.description } : {}),
    };
  }

  private textOf(block: acp.ContentBlock): string {
    switch (block.type) {
      case 'text':
        return block.text;
      case 'resource_link':
        return `[${block.name}](${block.uri})`;
      default:
        return '';
    }
  }

  /** All of what a request says it would do: its own text, or its input written out. */
  private textFrom(toolCall: acp.ToolCallUpdate): string {
    const text = this.joinText(
      (toolCall.content ?? []).map((item) =>
        item.type === 'content' ? this.textOf(item.content) : '',
      ),
    );
    return text || (toolCall.rawInput === undefined ? '' : this.writtenOut(toolCall.rawInput));
  }

  /** A text as its card holds it: a long one cut, with how many of its characters that leaves out. */
  private onCard(text: string): { readonly detail: string; readonly detailCut?: number } {
    if (text.length <= MAX_DETAIL) return { detail: text };
    const kept = MAX_DETAIL - 1;
    return { detail: `${text.slice(0, kept)}…`, detailCut: text.length - kept };
  }

  private severityOf(severity: string): NoticeSeverity {
    return severity === 'warning' || severity === 'error' ? severity : 'info';
  }

  private joinText(parts: readonly (string | null | undefined)[]): string {
    return parts.filter((part): part is string => Boolean(part)).join('\n');
  }
}
