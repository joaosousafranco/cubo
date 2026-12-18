import { MANIFEST_KEYS } from '@cubo/contract/kernel/AgentManifest';
import { OFFICE_TOOLS, type OfficeToolName } from '@cubo/contract/kernel/OfficeTools';
import { RUN_MODES, type RunMode } from '@cubo/contract/kernel/RunMode';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import type { AgentTypeInput } from './AgentType';
import { InvalidAgentTypeFailure } from './InvalidAgentTypeFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SkillFiles } from './SkillFiles';

const MAX_MANIFEST = 40_000;
/**
 * Reads an agent type's AGENT.md: its frontmatter (title, description, harness, run-mode, model, effort, skills, tools,
 * may-run, recurrent) and the persona after it. Anything it does not know is refused, so a typo does not go unnoticed.
 * With no harness, the type runs on any; with no title, the office names it from the persona.
 */
/** What an AGENT.md reads as: a title and persona always there, though either may be empty. */
export type ManifestInput = AgentTypeInput & {
  readonly title: string;
  readonly instructions: string;
};

/** Reads an agent type's AGENT.md into what the office keeps of the type. */
@Injectable()
export class AgentManifest {
  constructor(private readonly skillFiles: SkillFiles) {}

  private invalid(reason: string) {
    return new InvalidAgentTypeFailure(reason);
  }

  private isKey(key: string): key is (typeof MANIFEST_KEYS)[number] {
    return MANIFEST_KEYS.some((known) => known === key);
  }

  private isRunMode(value: string): value is RunMode {
    return RUN_MODES.some((mode) => mode === value);
  }

  private isTool(value: string): value is OfficeToolName {
    return OFFICE_TOOLS.some((tool) => tool === value);
  }

  private listOf(value: string) {
    return value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
  }

  private flag(
    fields: Map<string, string>,
    key: string,
  ): Result<boolean | undefined, InvalidAgentTypeFailure> {
    const value = fields.get(key);
    if (value === undefined) return Ok(undefined);
    if (value === 'true' || value === 'false') return Ok(value === 'true');
    return Fail(this.invalid(`${key} is true or false, not “${value}”.`));
  }

  parseAgentManifest(text: string): Result<ManifestInput, InvalidAgentTypeFailure> {
    const source = text.replace(/^﻿/, '').replace(/\r\n/g, '\n');
    if (source.length > MAX_MANIFEST)
      return Fail(this.invalid(`An AGENT.md has at most ${MAX_MANIFEST} characters.`));
    const lines = source.split('\n');
    const end = lines.indexOf('---', 1);
    if (lines[0] !== '---' || end < 0)
      return Fail(this.invalid('An AGENT.md starts with frontmatter between two --- lines.'));
    const fields = this.skillFiles.frontmatter(lines.slice(1, end));
    const unknown = [...fields.keys()].find((key) => !this.isKey(key));
    if (unknown)
      return Fail(
        this.invalid(
          `An AGENT.md has no field called ${unknown}. It knows ${MANIFEST_KEYS.join(', ')}.`,
        ),
      );
    const runMode = fields.get('run-mode') ?? '';
    if (!this.isRunMode(runMode))
      return Fail(this.invalid(`run-mode is one of ${RUN_MODES.join(', ')}.`));
    const toolsText = fields.get('tools');
    const tools =
      toolsText === undefined ? undefined : toolsText === 'none' ? [] : this.listOf(toolsText);
    const wrongTool = tools?.find((tool) => !this.isTool(tool));
    if (wrongTool)
      return Fail(
        this.invalid(`tools are ${OFFICE_TOOLS.join(', ')} or none, not “${wrongTool}”.`),
      );
    const flags = {
      mayWrite: this.flag(fields, 'may-write'),
      mayRun: this.flag(fields, 'may-run'),
      recurrent: this.flag(fields, 'recurrent'),
    };
    for (const [, failure] of Object.values(flags)) if (failure) return Fail(failure);
    const [mayWrite] = flags.mayWrite;
    const [mayRun] = flags.mayRun;
    const [recurrent] = flags.recurrent;
    const model = fields.get('model');
    const effort = fields.get('effort');
    const harness = fields.get('harness');
    return Ok({
      title: fields.get('title') ?? '',
      description: fields.get('description') ?? '',
      instructions: lines
        .slice(end + 1)
        .join('\n')
        .trim(),
      ...(harness ? { harnessId: harness } : {}),
      defaultRunMode: runMode,
      model: model ?? '',
      effort: effort ?? '',
      skills: this.listOf(fields.get('skills') ?? ''),
      ...(tools ? { tools: tools.filter((value) => this.isTool(value)) } : {}),
      mayWrite: mayWrite ?? true,
      mayRun: mayRun ?? true,
      recurrent: recurrent ?? false,
    });
  }
}
