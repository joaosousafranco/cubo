import type { SelectOption } from '@cubo/contract/kernel/AgentActivity';
import type { HarnessCompaction } from '@cubo/contract/kernel/Compaction';
import { MODEL_TIERS, type TierMap } from '@cubo/contract/kernel/Models';
import type { RunMode } from '@cubo/contract/kernel/RunMode';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { BuiltInHarnessFailure } from './BuiltInHarnessFailure';
import type { Harness, HarnessInput, HarnessProbe } from './Harness';
import { InvalidHarnessFailure } from './InvalidHarnessFailure';

const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

const MAX_MODEL_ID = 200;

const MAX_COMPACT_COMMAND = 100;

/** Makes and changes harnesses, checked: their environment, tiers, compaction, probes and modes. */
@Injectable()
export class HarnessRules {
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
    return Ok({
      ...this.withoutProbe(harness),
      name: valid.name,
      description: valid.description ?? harness.description,
      launch: { kind: 'command', command: valid.command, args: valid.args ?? [] },
      env: valid.env ?? harness.env,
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
    return Ok({ ...this.withoutProbe(harness), env });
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

  private environmentFailure(
    env: Readonly<Record<string, string>>,
  ): InvalidHarnessFailure | undefined {
    const badVariable = Object.keys(env).find((name) => !ENV_NAME.test(name));
    return badVariable === undefined
      ? undefined
      : new InvalidHarnessFailure(`"${badVariable}" is not a valid environment variable name.`);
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
