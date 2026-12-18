import { createInterface } from 'node:readline';
import type { Readable, Writable } from 'node:stream';

import { Injectable } from '@nestjs/common';

export type BridgeOptions = {
  readonly input: Readable;
  readonly output: Writable;
  readonly url: string;
  readonly token: string;
  readonly fetch: typeof fetch;
};

/**
 * Carries an agent's MCP messages, one JSON line each on stdio, to the office's HTTP MCP server, and writes back what the server
 * answers. For agents that start MCP servers as programs but cannot reach one over HTTP. Ends when the agent closes stdin.
 */
@Injectable()
export class StdioBridge {
  async run(options: BridgeOptions): Promise<void> {
    const pending: Promise<void>[] = [];
    for await (const line of createInterface({
      input: options.input,
      crlfDelay: Number.POSITIVE_INFINITY,
    })) {
      if (line.trim()) pending.push(this.forward(line, options));
    }
    await Promise.all(pending);
  }

  private async forward(line: string, options: BridgeOptions): Promise<void> {
    const reply = await options
      .fetch(options.url, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${options.token}`,
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
        },
        body: line,
      })
      .then(
        async (response) => ({
          ok: response.ok,
          status: response.status,
          body: await response.text(),
        }),
        (error: unknown) => ({ ok: false, status: 0, body: String(error) }),
      );
    if (reply.ok) {
      for (const message of this.messagesIn(reply.body)) options.output.write(`${message}\n`);
      return;
    }
    const id = this.requestId(line);
    if (id === undefined) return;
    const message = reply.status
      ? `The office refused the call (${reply.status}).`
      : `The office is not reachable: ${reply.body}`;
    options.output.write(
      `${JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32603, message } })}\n`,
    );
  }

  /** The JSON-RPC messages in a reply: a JSON body, or the data of each server-sent event. Empty for a notification's 202. */
  private messagesIn(body: string): string[] {
    const text = body.trim();
    if (!text) return [];
    if (text.startsWith('{') || text.startsWith('[')) return [text];
    return text
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice('data:'.length).trim())
      .filter(Boolean);
  }

  /** The id of a request, so a failure can answer it; notifications have none. */
  private requestId(line: string): string | number | undefined {
    const parsed: unknown = this.safeParse(line);
    if (typeof parsed !== 'object' || parsed === null || !('id' in parsed)) return undefined;
    const { id } = parsed;
    return typeof id === 'string' || typeof id === 'number' ? id : undefined;
  }

  private safeParse(text: string): unknown {
    try {
      return JSON.parse(text);
    } catch {
      return undefined;
    }
  }
}
