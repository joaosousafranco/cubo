import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { MANIFEST_KEYS } from '#shared/kernel/AgentManifest';
import { OFFICE_TOOLS, type OfficeToolName } from '#shared/kernel/OfficeTools';
import { RUN_MODES, type RunMode } from '#shared/kernel/RunMode';

import { frontmatter } from '../library/Skill';
import type { AgentTypeInput } from './AgentType';
import { InvalidAgentTypeFailure } from './failures/InvalidAgentTypeFailure';

const MAX_MANIFEST = 40_000;

const invalid = (reason: string) => new InvalidAgentTypeFailure(reason);

const isKey = (key: string): key is (typeof MANIFEST_KEYS)[number] => MANIFEST_KEYS.some((known) => known === key);
const isRunMode = (value: string): value is RunMode => RUN_MODES.some((mode) => mode === value);
const isTool = (value: string): value is OfficeToolName => OFFICE_TOOLS.some((tool) => tool === value);

const listOf = (value: string) =>
  value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

function flag(fields: Map<string, string>, key: string): Result<boolean | undefined, InvalidAgentTypeFailure> {
  const value = fields.get(key);
  if (value === undefined) return Ok(undefined);
  if (value === 'true' || value === 'false') return Ok(value === 'true');
  return Fail(invalid(`${key} is true or false, not “${value}”.`));
}

/**
 * Reads an agent type's AGENT.md: its frontmatter (title, description, harness, run-mode, model, effort, skills, tools,
 * may-run, recurrent) and the persona after it. Anything it does not know is refused, so a typo does not go unnoticed.
 * With no harness, the type runs on any; with no title, the office names it from the persona.
 */
/** What an AGENT.md reads as: a title and persona always there, though either may be empty. */
export type ManifestInput = AgentTypeInput & { readonly title: string; readonly instructions: string };

export function parseAgentManifest(text: string): Result<ManifestInput, InvalidAgentTypeFailure> {
  const source = text.replace(/^﻿/, '').replace(/\r\n/g, '\n');
  if (source.length > MAX_MANIFEST) return Fail(invalid(`An AGENT.md has at most ${MAX_MANIFEST} characters.`));
  const lines = source.split('\n');
  const end = lines.indexOf('---', 1);
  if (lines[0] !== '---' || end < 0) return Fail(invalid('An AGENT.md starts with frontmatter between two --- lines.'));
  const fields = frontmatter(lines.slice(1, end));
  const unknown = [...fields.keys()].find((key) => !isKey(key));
  if (unknown)
    return Fail(invalid(`An AGENT.md has no field called ${unknown}. It knows ${MANIFEST_KEYS.join(', ')}.`));
  const runMode = fields.get('run-mode') ?? '';
  if (!isRunMode(runMode)) return Fail(invalid(`run-mode is one of ${RUN_MODES.join(', ')}.`));
  const toolsText = fields.get('tools');
  const tools = toolsText === undefined ? undefined : toolsText === 'none' ? [] : listOf(toolsText);
  const wrongTool = tools?.find((tool) => !isTool(tool));
  if (wrongTool) return Fail(invalid(`tools are ${OFFICE_TOOLS.join(', ')} or none, not “${wrongTool}”.`));
  const flags = {
    mayWrite: flag(fields, 'may-write'),
    mayRun: flag(fields, 'may-run'),
    recurrent: flag(fields, 'recurrent'),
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
    skills: listOf(fields.get('skills') ?? ''),
    ...(tools ? { tools: tools.filter(isTool) } : {}),
    mayWrite: mayWrite ?? true,
    mayRun: mayRun ?? true,
    recurrent: recurrent ?? false,
  });
}
