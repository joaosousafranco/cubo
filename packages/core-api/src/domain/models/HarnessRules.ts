import type { SelectOption } from '@cubo/contract/kernel/AgentActivity';
import type { HarnessCompaction } from '@cubo/contract/kernel/Compaction';
import { MODEL_TIERS, type TierMap } from '@cubo/contract/kernel/Models';
import { RUN_MODES, type RunMode } from '@cubo/contract/kernel/RunMode';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { BuiltInHarnessFailure } from './BuiltInHarnessFailure';
import type { Harness, HarnessDraft, HarnessInput, HarnessProbe } from './Harness';
import { InvalidHarnessFailure } from './InvalidHarnessFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SecretSigns } from './SecretSigns';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SkillFiles } from './SkillFiles';

const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** What ends a variable's name on a line that goes on to give its value: a ":", an "=" or a space. */
const NAME_END = /[:=\s]/;

const MAX_MODEL_ID = 200;

const MAX_COMPACT_COMMAND = 100;

const MODE_LINE = `A mode line is <run mode>: <mode id>, with a run mode of ${RUN_MODES.join(', ')}.`;

/** Makes and changes harnesses, checked: their environment, tiers, compaction, probes and modes. */
@Injectable()
export class HarnessRules {
  constructor(
    private readonly skillFiles: SkillFiles,
    private readonly secretSigns: SecretSigns,
  ) {}

  /**
   * Reads a HARNESS.md: frontmatter with `name`, `description` and `command`, then the sections `## Args` (one argument
   * per line), `## Environment` (one variable name per line, never a value) and `## Modes` (`<run mode>: <mode id>`).
   * Anything else is notes for the user.
   */
  parseHarnessDraft(text: string): Result<HarnessDraft, InvalidHarnessFailure> {
    const lines = this.skillFiles.fileText(text).split('\n');
    const end = lines.indexOf('---', 1);
    if (lines[0] !== '---' || end < 0) {
      return Fail(
        new InvalidHarnessFailure('A HARNESS.md starts with frontmatter between two --- lines.'),
      );
    }
    const fields = this.skillFiles.frontmatter(lines.slice(1, end));
    const sections = this.sections(lines.slice(end + 1));
    const [modeMap, modesFailure] = this.modesOf(sections.get('modes') ?? []);
    if (modesFailure) return Fail(modesFailure);
    const [envNames, envFailure] = this.envNamesOf(sections.get('environment') ?? []);
    if (envFailure) return Fail(envFailure);
    const args = sections.get('args') ?? [];
    const [input, failure] = this.validInput({
      name: fields.get('name') ?? '',
      description: fields.get('description') ?? '',
      command: fields.get('command') ?? '',
      args,
      modeMap,
    });
    if (failure) return Fail(failure);
    if (this.secretSigns.wordsCarrySecret([input.command, ...args])) {
      return Fail(
        new InvalidHarnessFailure(
          'Write the command without the secret; name a variable under ## Environment and type its value when you save.',
        ),
      );
    }
    return Ok({ input, envNames });
  }

  /** Whether the harness's command line carries a secret, which a workshop's agent must not read. */
  carriesSecret(harness: Harness): boolean {
    return (
      harness.launch.kind === 'command' &&
      this.secretSigns.wordsCarrySecret([harness.launch.command, ...harness.launch.args])
    );
  }

  /** Whether a change starts another program (another command or arguments), which must not get the values kept. */
  relaunches(harness: Harness, input: Omit<HarnessInput, 'env'>): boolean {
    const launch = harness.launch;
    if (launch.kind !== 'command') return true;
    const args = input.args ?? [];
    return (
      input.command !== launch.command ||
      args.length !== launch.args.length ||
      args.some((arg, index) => arg !== launch.args[index])
    );
  }

  /** A harness as the HARNESS.md that reads back as it: its environment by name only, never a value. */
  harnessText(harness: Harness): string {
    const command =
      harness.launch.kind === 'command' ? harness.launch.command : harness.launch.entry;
    const args = harness.launch.kind === 'command' ? harness.launch.args : [];
    return [
      '---',
      `name: ${this.fieldValue(harness.name)}`,
      `description: ${this.fieldValue(harness.description)}`,
      `command: ${this.fieldValue(command)}`,
      '---',
      '',
      '## Args',
      ...args,
      '',
      '## Environment',
      ...Object.keys(harness.env),
      '',
      '## Modes',
      ...Object.entries(harness.modeMap).map(([mode, id]) => `${mode}: ${id}`),
      '',
    ].join('\n');
  }

  private sections(lines: readonly string[]): Map<string, string[]> {
    const sections = new Map<string, string[]>();
    let current: string[] | undefined;
    for (const line of lines) {
      const heading = /^##\s+(.+)$/.exec(line);
      if (heading) {
        current = [];
        sections.set(heading[1]!.trim().toLowerCase(), current);
      } else if (current && line.trim()) {
        current.push(line.trim());
      }
    }
    return sections;
  }

  private envNamesOf(lines: readonly string[]): Result<string[], InvalidHarnessFailure> {
    const names: string[] = [];
    for (const [index, name] of lines.entries()) {
      // A refusal never repeats the line: what follows a name may be the secret itself.
      if (NAME_END.test(name)) {
        return Fail(
          new InvalidHarnessFailure(
            "Write only the variable's name; you type its value when you save.",
          ),
        );
      }
      if (!ENV_NAME.test(name)) {
        return Fail(
          new InvalidHarnessFailure(
            `Line ${index + 1} under ## Environment is not a valid environment variable name.`,
          ),
        );
      }
      if (names.includes(name)) return Fail(new InvalidHarnessFailure(`${name} is named twice.`));
      names.push(name);
    }
    return Ok(names);
  }

  private modesOf(
    lines: readonly string[],
  ): Result<Partial<Record<RunMode, string>>, InvalidHarnessFailure> {
    const modes: Partial<Record<RunMode, string>> = {};
    for (const line of lines) {
      const [, mode = '', id = ''] = /^([^:]+):(.*)$/.exec(line) ?? [];
      const runMode = RUN_MODES.find((one) => one === mode.trim());
      if (!runMode || !id.trim()) return Fail(new InvalidHarnessFailure(MODE_LINE));
      if (modes[runMode]) return Fail(new InvalidHarnessFailure(`${runMode} is named twice.`));
      modes[runMode] = id.trim();
    }
    return Ok(modes);
  }

  /** A frontmatter value that reads back as written: quoted when the reader would otherwise strip its first character. */
  private fieldValue(value: string): string {
    return /^["'>|]/.test(value) ? `"${value}"` : value;
  }
  createCustomHarness(id: string, input: HarnessInput): Result<Harness, InvalidHarnessFailure> {
    const [valid, failure] = this.validInput(input);
    if (failure) {
      return Fail(failure);
    }
    return Ok({
      id,
      name: valid.name,
      description: valid.description ?? '',
      launch: { kind: 'command', command: valid.command, args: valid.args ?? [] },
      env: valid.env ?? {},
      modeMap: valid.modeMap ?? {},
      builtIn: false,
    });
  }

  /** Changes a custom harness; a built-in one ships with Cubo, so only its environment can change. */
  updateHarness(
    harness: Harness,
    input: HarnessInput,
  ): Result<Harness, InvalidHarnessFailure | BuiltInHarnessFailure> {
    if (harness.builtIn) {
      return Fail(new BuiltInHarnessFailure(harness.id));
    }
    const [valid, failure] = this.validInput(input);
    if (failure) {
      return Fail(failure);
    }
    // Another program must not get the values kept for the old one.
    const stored = this.relaunches(harness, valid) ? {} : harness.env;
    return Ok({
      ...this.withoutProbe(harness),
      name: valid.name,
      description: valid.description ?? harness.description,
      launch: { kind: 'command', command: valid.command, args: valid.args ?? [] },
      env: valid.env ? this.keepStored(stored, valid.env) : stored,
      modeMap: valid.modeMap ?? harness.modeMap,
    });
  }

  /**
   * Sets the variables the harness's agent starts with, on top of Cubo's own environment:
   * for example ANTHROPIC_BASE_URL and ANTHROPIC_API_KEY to send Claude Code through an LLM gateway.
   * What the agent offers, and whether it needs a sign-in, may change, so the old probe is forgotten.
   */
  configureEnvironment(
    harness: Harness,
    rawEnv: Readonly<Record<string, string>>,
  ): Result<Harness, InvalidHarnessFailure> {
    const env = Object.fromEntries(
      Object.entries(rawEnv).map(([name, value]) => [name.trim(), value]),
    );
    const failure = this.environmentFailure(env);
    if (failure) {
      return Fail(failure);
    }
    return Ok({ ...this.withoutProbe(harness), env: this.keepStored(harness.env, env) });
  }

  /** Sets the model each tier runs on, also on a built-in harness: which models there are depends on the user's setup. */
  setTierMap(harness: Harness, rawMap: TierMap): Result<Harness, InvalidHarnessFailure> {
    const entries = MODEL_TIERS.flatMap((tier) => {
      const model = rawMap[tier]?.trim();
      return model ? [[tier, model] as const] : [];
    });
    if (entries.some(([, model]) => model.length > MAX_MODEL_ID)) {
      return Fail(new InvalidHarnessFailure(`A model id has at most ${MAX_MODEL_ID} characters.`));
    }
    const { tierMap: _old, ...rest } = harness;
    return Ok(entries.length > 0 ? { ...rest, tierMap: Object.fromEntries(entries) } : rest);
  }

  /** How the office compacts the harness's sessions; automatic, the default, is not kept. */
  setCompaction(
    harness: Harness,
    compaction: HarnessCompaction,
  ): Result<Harness, InvalidHarnessFailure> {
    const { compaction: _old, ...rest } = harness;
    if (compaction.mode === 'auto') return Ok(rest);
    if (compaction.mode === 'off') return Ok({ ...rest, compaction });
    const command = compaction.command.trim().replace(/^\//, '').trim();
    if (command.length === 0 || command.length > MAX_COMPACT_COMMAND) {
      return Fail(
        new InvalidHarnessFailure(`A compact command has 1 to ${MAX_COMPACT_COMMAND} characters.`),
      );
    }
    return Ok({ ...rest, compaction: { mode: 'command', command } });
  }

  private withoutProbe(harness: Harness): Harness {
    const { probe: _probe, ...rest } = harness;
    return rest;
  }

  /** A variable sent with no value keeps the one it has: the office never shows a value, so an editor cannot send it back. */
  private keepStored(
    stored: Readonly<Record<string, string>>,
    env: Readonly<Record<string, string>>,
  ): Readonly<Record<string, string>> {
    return Object.fromEntries(
      Object.entries(env).map(([name, value]) => [
        name,
        value === '' ? (stored[name] ?? '') : value,
      ]),
    );
  }

  private environmentFailure(
    env: Readonly<Record<string, string>>,
  ): InvalidHarnessFailure | undefined {
    const badVariable = Object.keys(env).find((name) => !ENV_NAME.test(name));
    if (badVariable === undefined) return undefined;
    // Only what comes before a ":", "=" or space is named: what follows may be the secret itself.
    const [shown = ''] = badVariable.split(NAME_END);
    return shown === badVariable
      ? new InvalidHarnessFailure(`"${badVariable}" is not a valid environment variable name.`)
      : new InvalidHarnessFailure(
          `Write "${shown}" alone: a variable's name has no ":", "=" or spaces.`,
        );
  }

  private validInput(input: HarnessInput): Result<HarnessInput, InvalidHarnessFailure> {
    const name = input.name.trim();
    if (name.length === 0) {
      return Fail(new InvalidHarnessFailure('A harness needs a name.'));
    }
    const command = input.command.trim();
    if (command.length === 0) {
      return Fail(new InvalidHarnessFailure('A harness needs a command to start its ACP agent.'));
    }
    const envFailure = this.environmentFailure(input.env ?? {});
    if (envFailure) {
      return Fail(envFailure);
    }
    return Ok({
      ...input,
      name,
      command,
      ...(input.description ? { description: input.description.trim() } : {}),
    });
  }

  recordProbe(harness: Harness, probe: HarnessProbe): Harness {
    return { ...harness, probe };
  }

  resolveModeId(
    harness: Harness,
    runMode: RunMode,
    availableModes: readonly SelectOption[],
  ): string | undefined {
    const mapped = harness.modeMap[runMode];
    return availableModes.some((mode) => mode.id === mapped) ? mapped : undefined;
  }

  splitCommandLine(text: string): string[] {
    const tokens = text.match(/"[^"]*"|'[^']*'|\S+/g) ?? [];
    return tokens.map((token) => (/^(["']).*\1$/.test(token) ? token.slice(1, -1) : token));
  }
}
