import { Fail, isFailure, Ok } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import { ConnectorCallFailure } from '../../../domain/models/ConnectorCallFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ConnectorsService } from '../../../domain/services/connectors-service/ConnectorsService';
import { type OfficeTool, ToolRefusal } from '../office-tool/OfficeTool';
import { ToolFamily } from '../tool-family/ToolFamily';

const KIND_NAMES = {
  mcpStdio: 'MCP server',
  mcpHttp: 'MCP server',
  openapi: 'REST API',
  graphql: 'GraphQL API',
} as const;

/**
 * The tools a person uses the office's connections with: what they may use and what each can do, and a call the office
 * makes for them, signed in. They never see the sign-in.
 */
@Injectable()
export class ConnectorTools extends ToolFamily {
  constructor(private readonly connectors: ConnectorsService) {
    super();
  }

  tools(): OfficeTool[] {
    return [
      this.define({
        name: 'connections_list',
        description:
          'Lists the connections (MCP servers, REST and GraphQL APIs) you may use, with what each can do. The office signs ' +
          'every call in for you: you never need a token.',
        input: z.object({}),
        run: async ({ taskId }) => {
          const [usable, failure] = await this.connectors.usable(taskId);
          if (failure) return Fail(new ToolRefusal('The office could not read its connections.'));
          if (usable.length === 0) return Ok('There are no connections you may use.');
          return Ok(
            usable
              .map((connector) =>
                [
                  `## ${connector.name} (${KIND_NAMES[connector.kind]}; changes ${connector.writes === 'off' ? 'refused' : 'wait for the user’s OK'})`,
                  ...connector.operations.map(
                    (operation) =>
                      `- ${operation.name} (${operation.write ? 'changes something' : 'reads'})${operation.description ? `: ${operation.description}` : ''}`,
                  ),
                  ...(connector.operations.length === 0 ? ['- nothing found yet'] : []),
                ].join('\n'),
              )
              .join('\n\n'),
          );
        },
      }),
      this.define({
        name: 'connection_call',
        description:
          'Calls an operation of a connection for you, signed in. For a REST API give "input" as { path, query, body }; for ' +
          'GraphQL as { query, variables }; for an MCP server, the tool’s own arguments.',
        input: z.object({
          connection: z.string().describe('The connection’s name, as connections_list gives it.'),
          operation: z.string().describe('The operation’s name, as connections_list gives it.'),
          input: z.record(z.string(), z.unknown()).optional().describe('What the operation needs.'),
        }),
        run: async ({ taskId }, { connection, operation, input }) => {
          const [answer, failure] = await this.connectors.call(
            taskId,
            connection,
            operation,
            input ?? {},
          );
          if (!failure) return Ok(answer);
          return Fail(
            new ToolRefusal(
              isFailure(ConnectorCallFailure)(failure)
                ? failure.message
                : 'The office could not read its connections.',
            ),
          );
        },
      }),
    ];
  }
}
