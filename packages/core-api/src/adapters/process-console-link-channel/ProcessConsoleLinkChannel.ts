import { createInterface } from 'node:readline';
import type { Readable } from 'node:stream';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ConfigService } from '@nestjs/config';

import { OFFICE_CONFIG_TOKEN, type OfficeConfig } from '../../app/office-configuration.service';
import { OFFICE_TERMINAL_MARKER } from '../../domain/models/OfficeTerminalMarker';
import { ConsoleLinkChannel } from '../../domain/ports/ConsoleLinkChannel';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { BrowserLauncher } from '../browser-launcher/BrowserLauncher';

/** What the channel uses of the office's process: its parent's channel (when it has a parent), its terminal. */
export type ChannelProcess = {
  readonly send?: (message: object) => unknown;
  /** False once the parent closed the channel; `send` stays defined then, and sending would crash the process. */
  readonly connected?: boolean;
  on(event: 'message', listener: (message: unknown) => void): unknown;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly stdin: Readable & { readonly isTTY?: boolean };
  readonly stdout: { write(text: string): unknown };
};

const OPEN_CONSOLE = 'open-console';
const CONSOLE_LINK = 'console-link';

/**
 * Asks and answers over what only the person who runs the office holds. Started by the desktop app, it is the process
 * channel the two share: the app asks `{ kind: 'open-console' }` and hears `{ kind: 'console-link', url }`. Started in a
 * terminal, Enter in that terminal asks, and the link is printed there (and opened when the office opens its browser).
 */
@Injectable()
export class ProcessConsoleLinkChannel extends ConsoleLinkChannel {
  protected readonly host: ChannelProcess = process;

  constructor(
    private readonly config: ConfigService,
    private readonly launcher: BrowserLauncher,
  ) {
    super();
  }

  /**
   * Enter is off when stdin is not a terminal (for example Git Bash/mintty), and the hint is hidden then. It is off too
   * in a terminal of the office's own, where agents can type: only the desktop app makes links there.
   */
  get keyboard(): boolean {
    return !this.host.send && this.host.stdin.isTTY === true && !this.inOfficeTerminal();
  }

  /** A link is written to a terminal of the office's own never, since agents read what is written there. */
  get showsLinks(): boolean {
    return this.host.send !== undefined || !this.inOfficeTerminal();
  }

  onRequest(listener: () => void): void {
    if (this.host.send) {
      this.host.on('message', (message) => {
        if (this.asksForTheConsole(message)) listener();
      });
    } else if (this.keyboard) {
      createInterface({ input: this.host.stdin }).on('line', () => listener());
    }
  }

  send(url: string): void {
    if (this.host.send) {
      // Started with a channel: the answer only goes back over it, and nowhere when the parent already closed it.
      if (this.host.connected) this.host.send({ kind: CONSOLE_LINK, url });
      return;
    }
    this.host.stdout.write(`Cubo console link: ${url}\n`);
    // Dev opens too (the start itself leaves it to the dev server): Enter asked for a link, so the person wants the page.
    if (this.config.get<OfficeConfig>(OFFICE_CONFIG_TOKEN)!.CUBO_OPEN) this.launcher.open(url);
  }

  private inOfficeTerminal(): boolean {
    return (this.host.env[OFFICE_TERMINAL_MARKER] ?? '') !== '';
  }

  private asksForTheConsole(message: unknown): boolean {
    return (
      typeof message === 'object' &&
      message !== null &&
      'kind' in message &&
      message.kind === OPEN_CONSOLE
    );
  }
}
