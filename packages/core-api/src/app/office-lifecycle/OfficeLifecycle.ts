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
import { OfficeAddresses } from '../../domain/models/OfficeAddresses';
import { StorageFailure } from '../../domain/models/StorageFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentRuntime } from '../../domain/ports/AgentRuntime';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ConsoleLinkChannel } from '../../domain/ports/ConsoleLinkChannel';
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
  private token = '';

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
  ) {
    this.config = configService.get<OfficeConfig>(OFFICE_CONFIG_TOKEN)!;
  }

  async start(): Promise<Result<void, StorageFailure>> {
    const [, loadFailure] = await this.loading
      .load()
      .catch((error: unknown) => Fail(new StorageFailure(error)));
    if (loadFailure) return Fail(loadFailure);
    const [token, tokenFailure] = await this.tokenFile.token().then(
      (value) => Ok<string>(value),
      (error: unknown) => Fail<string, StorageFailure>(new StorageFailure(error)),
    );
    if (tokenFailure) return Fail(tokenFailure);
    this.token = token;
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

    const remote = !LOOPBACKS.includes(host);
    const url = this.consoleLink({ host, port });
    if (this.config.CUBO_OPEN && !this.config.CUBO_DEV) this.browserLauncher.open(url);
    // From now on whoever runs the office can ask for a new link, on a channel only they hold.
    this.consoleLinks.onRequest(() => this.consoleLinks.send(this.consoleLink({ host, port })));
    return [
      `Cubo is running at ${url}`,
      ...(remote
        ? ['Remote access is on: anyone who has this link can run agents on this computer.']
        : []),
      ...(this.consoleLinks.keyboard ? ['Press Enter for a new console link.'] : []),
    ];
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

  /** The link that opens the console of the office listening here. */
  private consoleLink({ host, port }: ListeningAddress): string {
    const shownHost = LOOPBACKS.includes(host) ? '127.0.0.1' : this.bracketed(host);
    const webPort = this.config.CUBO_DEV ? port + DEV_WEB_PORT_OFFSET : port;
    return `http://${shownHost}:${webPort}/?token=${this.token}`;
  }

  private bracketed(host: string): string {
    return host.includes(':') ? `[${host}]` : host;
  }
}
