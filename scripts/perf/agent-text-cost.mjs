#!/usr/bin/env node
// What every built-in agent type's session starts with: its composed instructions (as TaskRunner composes them), and
// the text of each built-in skill. Chars, and about 4 chars per token. Usage: node scripts/perf/agent-text-cost.mjs
import { builtInTypes, dist, withOfficeContext } from './lib/context.mjs';
import { runWhenMain, table } from './lib/report.mjs';

const tokens = (chars) => Math.round(chars / 4);

export async function measure() {
  return withOfficeContext(async (app) => {
    const { Instructions } = dist('domain/models/Instructions');
    const { SkillLibrary } = dist('domain/services/skill-library/SkillLibrary');
    const { SettingsService } = dist('domain/services/settings-service/SettingsService');
    const instructions = app.get(Instructions);
    const library = app.get(SkillLibrary);
    const teamwork = app.get(SettingsService).current().teamwork;
    const types = await builtInTypes(app);
    const floor = {
      id: 'perf-floor',
      name: 'reference',
      path: '/projects/reference',
      departments: [],
    };
    const member = { id: 'perf-member', name: 'Ada', agentTypeId: '' };
    const rows = [];
    for (const agentType of types) {
      for (const subTask of [false, true]) {
        const text = instructions.composeInstructions({
          floor,
          agentType,
          member: { ...member, agentTypeId: agentType.id },
          agentTypes: types,
          subTask,
          teamwork,
          skills: library.forType(agentType),
        });
        rows.push({ id: `${agentType.id}${subTask ? ' (sub-task)' : ''}`, chars: text.length });
      }
    }
    rows.sort((a, b) => b.chars - a.chars);
    const skills = library
      .list()
      .filter((skill) => skill.builtIn)
      .map((skill) => ({ id: skill.id, bytes: Buffer.byteLength(skill.text) }))
      .sort((a, b) => b.bytes - a.bytes);
    const lines = [
      `Composed instructions, ${types.length} built-in agent types:`,
      ...table(
        ['type', 'chars', '~tokens'],
        rows.map((row) => [row.id, row.chars, tokens(row.chars)]),
      ),
      '',
      `Built-in skills: ${skills.length}, ${skills.reduce((sum, skill) => sum + skill.bytes, 0)} bytes in all. Largest:`,
      ...table(
        ['skill', 'bytes', '~tokens'],
        skills.slice(0, 8).map((skill) => [skill.id, skill.bytes, tokens(skill.bytes)]),
      ),
    ];
    return {
      metrics: {
        'instructions.max.chars': rows[0]?.chars ?? 0,
        'skills.max.bytes': skills[0]?.bytes ?? 0,
      },
      lines,
    };
  });
}

await runWhenMain(import.meta.url, measure);
