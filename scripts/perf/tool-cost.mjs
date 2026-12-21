#!/usr/bin/env node
// The office's own MCP tools each built-in agent type's people are offered (TaskToolbox decides), with the chars of
// their names, descriptions and input schemas as the MCP server lists them. Usage: node scripts/perf/tool-cost.mjs
import { builtInTypes, corePackage, dist, withOfficeContext } from './lib/context.mjs';
import { runWhenMain, table } from './lib/report.mjs';

export async function measure() {
  return withOfficeContext(async (app) => {
    const { TaskToolbox } = dist('communication/tools/task-toolbox/TaskToolbox');
    const { z } = corePackage('zod');
    const toolbox = app.get(TaskToolbox);
    const types = await builtInTypes(app);
    const rows = [];
    for (const agentType of types) {
      // The real toolbox, asked for a task whose person is of this type.
      const asked = Object.assign(Object.create(Object.getPrototypeOf(toolbox)), toolbox, {
        journal: { get: () => ({ id: 'perf-task', agentTypeId: agentType.id }) },
        agentTypes: { get: async () => [agentType] },
      });
      const tools = await asked.toolsFor('perf-task');
      const chars = tools.reduce(
        (sum, tool) =>
          sum +
          tool.name.length +
          tool.description.length +
          JSON.stringify(z.toJSONSchema(tool.input)).length,
        0,
      );
      rows.push({ id: agentType.id, count: tools.length, chars });
    }
    rows.sort((a, b) => b.chars - a.chars);
    return {
      metrics: {
        'tools.max.count': Math.max(0, ...rows.map((row) => row.count)),
        'tools.max.chars': Math.max(0, ...rows.map((row) => row.chars)),
      },
      lines: [
        `Office tools offered, ${types.length} built-in agent types:`,
        ...table(
          ['type', 'tools', 'chars', '~tokens'],
          rows.map((row) => [row.id, row.count, row.chars, Math.round(row.chars / 4)]),
        ),
      ],
    };
  });
}

await runWhenMain(import.meta.url, measure);
