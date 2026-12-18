import { randomBytes } from 'node:crypto';

import { Injectable } from '@nestjs/common';

import type { ToolAccess, ToolEndpoint } from '../../../domain/ports/ToolAccess';

export const TOOL_SERVER_NAME = 'cubo';

/**
 * The keys to the office's tools, one per task, kept in memory: they are only good while this office runs. A task keeps its
 * key across sessions until it closes.
 */
@Injectable()
export class ToolGrants implements ToolAccess {
  private url: string | undefined;
  private readonly tokens = new Map<string, string>();
  private readonly tasks = new Map<string, string>();

  /** The office's server listens: its tools are at this address. */
  listen(url: string): void {
    this.url = url;
  }

  grant(taskId: string): ToolEndpoint | undefined {
    if (!this.url) return undefined;
    const token = this.tokens.get(taskId) ?? this.issue(taskId);
    return { name: TOOL_SERVER_NAME, url: this.url, token };
  }

  revoke(taskId: string): void {
    const token = this.tokens.get(taskId);
    this.tokens.delete(taskId);
    if (token) this.tasks.delete(token);
  }

  /** The task a key belongs to, if it is still good. */
  taskFor(token: string): string | undefined {
    return this.tasks.get(token);
  }

  /** A new key no one can guess. */
  protected newToken(): string {
    return randomBytes(32).toString('base64url');
  }

  private issue(taskId: string): string {
    const token = this.newToken();
    this.tokens.set(taskId, token);
    this.tasks.set(token, taskId);
    return token;
  }
}
