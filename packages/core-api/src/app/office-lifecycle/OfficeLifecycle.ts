import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ConfigService } from '@nestjs/config';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AccessTokenFile } from '../../adapters/access-token-file/AccessTokenFile';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { BrowserLauncher } from '../../adapters/browser-launcher/BrowserLauncher';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeEventHub } from '../../communication/gateways/events/OfficeEventHub';
import { MCP_PATH } from '../../communication/mcp/mcp.controller';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ToolGrants } from '../../communication/tools/tool-grants/ToolGrants';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ConsoleOrigins } from '../../domain/models/ConsoleOrigins';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeAddresses } from '../../domain/models/OfficeAddresses';
import { StorageFailure } from '../../domain/models/StorageFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentRuntime } from '../../domain/ports/AgentRuntime';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ConsoleLinkChannel } from '../../domain/ports/ConsoleLinkChannel';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ScratchSpace } from '../../domain/ports/ScratchSpace';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ConsolePairing } from '../../domain/services/console-pairing/ConsolePairing';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorBrowsers } from '../../domain/services/floor-browsers/FloorBrowsers';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorChats } from '../../domain/services/floor-chats/FloorChats';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorTerminals } from '../../domain/services/floor-terminals/FloorTerminals';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeOracle } from '../../domain/services/office-oracle/OfficeOracle';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../../domain/services/task-journal/TaskJournal';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskRunner } from '../../domain/services/task-runner/TaskRunner';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskTurns } from '../../domain/services/task-turns/TaskTurns';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Workshops } from '../../domain/services/workshops/Workshops';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { DataFolderProblem } from '../data-folder-problem/DataFolderProblem';
import { OFFICE_CONFIG_TOKEN, type OfficeConfig } from '../office-configuration.service';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeLoading } from '../office-loading/OfficeLoading';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeRoutines } from '../office-routines/OfficeRoutines';

export type ListeningAddress = { readonly host: string; readonly port: number };

const DEV_WEB_PORT_OFFSET = 1;
const LOOPBACKS = ['127.0.0.1', 'localhost', '::1'];
const ANY_OR_LOOPBACK = ['0.0.0.0', '::', '127.0.0.1', 'localhost'];

/**
 * The office as one thing that starts and stops: its data in, its routines running, its tools reachable once it
 * listens, and on the way out every agent, terminal and browser closed and every write on disk.
 */
@Injectable()
export class OfficeLifecycle {
  private readonly config: OfficeConfig;

  constructor(
    configService: ConfigService,
    private readonly loading: OfficeLoading,
    private readonly routines: OfficeRoutines,
    private readonly tokenFile: AccessTokenFile,
    private readonly browserLauncher: BrowserLauncher,
    private readonly folderProblem: DataFolderProblem,
    private readonly grants: ToolGrants,
    private readonly terminals: FloorTerminals,
    private readonly browsers: FloorBrowsers,
    private readonly chats: FloorChats,
    private readonly workshops: Workshops,
    private readonly runner: TaskRunner,
    private readonly oracle: OfficeOracle,
    private readonly turns: TaskTurns,
    private readonly runtime: AgentRuntime,
    private readonly journal: TaskJournal,
    private readonly hub: OfficeEventHub,
    private readonly addresses: OfficeAddresses,
    private readonly consoleLinks: ConsoleLinkChannel,
    private readonly origins: ConsoleOrigins,
    private readonly pairing: ConsolePairing,
    private readonly scratch: ScratchSpace,
  ) {
    this.config = configService.get<OfficeConfig>(OFFICE_CONFIG_TOKEN)!;
  }

  async start(): Promise<Result<void, StorageFailure>> {
    // Before anything may make a folder there.
    await this.scratch.clear();
    const [, loadFailure] = await this.loading
      .load()
      .catch((error: unknown) => Fail(new StorageFailure(error)));
    if (loadFailure) return Fail(loadFailure);
    const [, tokenFailure] = await this.tokenFile.token().then(
      (value) => Ok<string>(value),
      (error: unknown) => Fail<string, StorageFailure>(new StorageFailure(error)),
    );
    if (tokenFailure) return Fail(tokenFailure);
    await this.routines.start();
    return Ok(undefined);
  }

  /** What to tell the person when the office could not start, never a stack trace. */
  problem(failure: StorageFailure): string {
    return this.folderProblem.describe(this.config.CUBO_DATA_DIR, failure, process.platform);
  }

  /** Once the office listens: agents get its tools' address, and the person the link to open it. */
  listening({ host, port }: ListeningAddress): string[] {
    // Agents run on this computer: they reach the office's tools on the loopback address unless it listens elsewhere only.
    const toolsHost = ANY_OR_LOOPBACK.includes(host) ? '127.0.0.1' : host;
    this.grants.listen(`http://${this.bracketed(toolsHost)}:${port}${MCP_PATH}`);
    // The office's own addresses, which no tool of an agent may reach: its port, the console's in development, and the
    // names it was given.
    this.addresses.listening(this.config.CUBO_DEV ? [port, port + DEV_WEB_PORT_OFFSET] : [port], [
      host,
    ]);

    this.origins.listen({ host, port }, this.config.CUBO_DEV, this.config.CUBO_ORIGINS);

    const remote = !LOOPBACKS.includes(host);
    const shows = this.consoleLinks.showsLinks;
    // Where agents can read what is written, a link's code stays unwritten: the person opens the console from the tray.
    const shown = shows ? this.consoleLink({ host, port }) : this.consoleAddress({ host, port });
    // The browser gets a link of its own, so the printed one is never the code it already used up.
    if (shows && this.config.CUBO_OPEN && !this.config.CUBO_DEV)
      this.browserLauncher.open(this.consoleLink({ host, port }));
    // From now on whoever runs the office can ask for a new link, on a channel only they hold.
    this.consoleLinks.onRequest(() => this.consoleLinks.send(this.consoleLink({ host, port })));
    return [
      `Cubo is running at ${shown}`,
      ...(shows
        ? []
        : [
            'This terminal belongs to the office, where agents can read what is printed, so no console link is shown here. Open the console from the Cubo app, or start Cubo in your own terminal.',
          ]),
      ...(remote
        ? ['Remote access is on: anyone who has this link can run agents on this computer.']
        : []),
      ...(remote && this.config.CUBO_REMOTE_EVENTS
        ? [
            'Remote event senders are on: a program on another computer that holds the secret and the signing key of an event source can start work here. Over plain HTTP the secret and the event’s content can be read on the network, and signing does not encrypt them.',
          ]
        : []),
      ...(this.consoleLinks.keyboard ? ['Press Enter for a new console link.'] : []),
    ];
  }

  /**
   * The first thing on the way out, before the server waits for the requests under way: a harness check can keep one
   * open for minutes.
   */
  interrupt(): Promise<void> {
    return this.runtime.stopChecks();
  }

  async stop(): Promise<void> {
    this.routines.stop();
    this.terminals.shutdown();
    await this.browsers.shutdown();
    await this.chats.shutdown();
    await this.workshops.shutdown();
    await this.runner.shutdown();
    // The office's own questions (task names, reading turns) end before the agents do, and none starts after.
    await this.oracle.shutdown();
    // A turn being read then ends soon; what follows its reading (finishing the task, sweeping temporary staff) ends too.
    await this.turns.settle();
    await this.runtime.shutdown();
    await this.journal.flush();
    await this.hub.flush();
  }

  /** The address of the console of the office listening here. */
  private consoleAddress({ host, port }: ListeningAddress): string {
    const shownHost = LOOPBACKS.includes(host) ? '127.0.0.1' : this.bracketed(host);
    const webPort = this.config.CUBO_DEV ? port + DEV_WEB_PORT_OFFSET : port;
    return `http://${shownHost}:${webPort}/`;
  }

  /** A link that opens the console once, with a new launch code in its fragment, which no server ever receives. */
  private consoleLink(address: ListeningAddress): string {
    return `${this.consoleAddress(address)}#pair=${this.pairing.mintCode()}`;
  }

  private bracketed(host: string): string {
    return host.includes(':') ? `[${host}]` : host;
  }
}
