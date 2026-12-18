import { McpServer } from '@modelcontextprotocol/server';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { z } from 'zod';

/** An MCP server for the office's connection tests: one tool reads, one writes, one fails. */
const server = new McpServer({ name: 'notes', version: '1.0.0' });

server.registerTool(
  'list_notes',
  { description: 'Lists the notes', annotations: { readOnlyHint: true } },
  async () => ({
    content: [{ type: 'text', text: `notes for ${process.env.NOTES_TOKEN ?? 'nobody'}` }],
  }),
);

server.registerTool(
  'add_note',
  { inputSchema: z.object({ text: z.string() }) },
  async ({ text }) => ({
    content: [
      { type: 'text', text: `added ${text}` },
      { type: 'image', data: 'iVBORw0K', mimeType: 'image/png' },
    ],
  }),
);

server.registerTool('fail', { description: 'Always fails' }, async () => ({
  content: [{ type: 'text', text: 'it broke' }],
  isError: true,
}));

await server.connect(new StdioServerTransport());
