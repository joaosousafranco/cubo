import type { ToolStatus, ToolsSnapshot } from '@cubo/contract/kernel/ToolsForScripts';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentTypesRepository } from '../../../repositories/agent-types-repository/AgentTypesRepository';
import type { Task } from '../../models/Task';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { type CatalogueTool, ToolCatalogue } from '../../models/ToolCatalogue';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeEvents } from '../../ports/OfficeEvents';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock } from '../../ports/System';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ToolFinder, type ToolPresence } from '../../ports/ToolFinder';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ToolVersions } from '../../ports/ToolVersions';

const BLOCK_TITLE =
  '[Tools for scripts: use what is installed; do not install anything without asking]';

/**
 * The tools Cubo knows and which of them this computer has. It looks at the office's start and when asked again, never at
 * the start of a task: a task is given the list as the last look left it, by name and version only.
 */
@Injectable()
export class ToolsService {
  private current: ToolsSnapshot = { tools: [] };
  private running: Promise<void> | undefined;

  constructor(
    private readonly catalogue: ToolCatalogue,
    private readonly finder: ToolFinder,
    private readonly versions: ToolVersions,
    private readonly agentTypes: AgentTypesRepository,
    private readonly clock: Clock,
    private readonly events: OfficeEvents,
  ) {}

  /** What the last check found; no tools at all before the first one has ended. */
  snapshot(): ToolsSnapshot {
    return this.current;
  }

  /**
   * Looks for every tool of the catalogue on this system, and asks each one found its version. A second request while one
   * is running joins it. It never fails: a look that cannot be made leaves every tool "could not be checked", and the
   * office goes on without it.
   */
  check(): Promise<void> {
    // A failure after the look (the clock, a listener of the event) is dropped too: the start never waits for this, so a
    // rejection here would have nobody to hear it.
    this.running ??= this.checkNow()
      .catch(() => undefined)
      .finally(() => {
        this.running = undefined;
      });
    return this.running;
  }

  /**
   * Looks again once an install has ended: a look already running may have been made before it, and on Windows where
   * commands are has to be read again. It never fails.
   */
  async checkAfterInstall(): Promise<void> {
    await this.running;
    await this.finder.refresh().catch(() => undefined);
    await this.check();
  }

  private async checkNow(): Promise<void> {
    const tools = await this.look().catch(() =>
      this.catalogue.all().map((tool): ToolStatus => ({ name: tool.name, state: 'unreadable' })),
    );
    this.current = { checkedAt: this.clock.now(), tools };
    this.events.publish({ type: 'office.changed' });
  }

  private async look(): Promise<ToolStatus[]> {
    const platform = this.finder.platform;
    const tools = this.catalogue.all();
    const commands = [
      ...new Set(tools.flatMap((tool) => this.catalogue.commandsOf(tool, platform))),
    ];
    const presence = await this.finder.find(commands);
    return Promise.all(tools.map((tool) => this.statusOf(tool, platform, presence)));
  }

  private async statusOf(
    tool: CatalogueTool,
    platform: NodeJS.Platform,
    presence: ReadonlyMap<string, ToolPresence>,
  ): Promise<ToolStatus> {
    const commands = this.catalogue.commandsOf(tool, platform);
    const found = commands.find((command) => presence.get(command) === 'found');
    if (found) {
      const version = await this.versions.version(tool, found);
      return { name: tool.name, state: 'installed', ...(version ? { version } : {}) };
    }
    const unreadable = commands.some((command) => presence.get(command) === 'unreadable');
    return { name: tool.name, state: unreadable ? 'unreadable' : 'missing' };
  }

  /**
   * The block a task's first prompt carries after its kept scripts: what is installed, with versions, what is missing and
   * what could not be checked. Empty for a type that may not run commands, and before the first check has ended.
   */
  async open(task: Pick<Task, 'agentTypeId'>): Promise<string> {
    const [type] = await this.agentTypes.get(task.agentTypeId);
    if (type?.mayRun === false || !this.current.checkedAt) return '';
    const lines = [
      BLOCK_TITLE,
      this.line(
        'Installed',
        this.current.tools
          .filter((tool) => tool.state === 'installed')
          .map((tool) => (tool.version ? `${tool.name} ${tool.version}` : tool.name)),
      ),
      this.line('Missing', this.named('missing')),
      this.line('Not checked', this.named('unreadable')),
    ].filter((line) => line !== '');
    return `${lines.join('\n')}\n\n`;
  }

  private named(state: ToolStatus['state']): string[] {
    return this.current.tools.filter((tool) => tool.state === state).map((tool) => tool.name);
  }

  private line(label: string, names: readonly string[]): string {
    return names.length > 0 ? `${label}: ${names.join(', ')}` : '';
  }
}
