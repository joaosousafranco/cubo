import type { CatalogueTool } from '../src/domain/models/ToolCatalogue';
import type { ToolFinder, ToolPresence } from '../src/domain/ports/ToolFinder';
import type { ToolVersions } from '../src/domain/ports/ToolVersions';

/** A computer whose `PATH` holds what a test says: any other command is missing. */
export class FakeToolFinder implements ToolFinder {
  readonly platform: NodeJS.Platform = 'linux';
  /** What the finder says of each command; a command left out is missing. */
  presence: Record<string, ToolPresence> = {};

  async find(commands: readonly string[]): Promise<ReadonlyMap<string, ToolPresence>> {
    return new Map(commands.map((command) => [command, this.presence[command] ?? 'missing']));
  }

  async refresh(): Promise<void> {}

  async locate(command: string): Promise<string | undefined> {
    return this.presence[command] === 'found' ? `/fake/bin/${command}` : undefined;
  }
}

/** Tools that say the versions a test gives them, by command. */
export class FakeToolVersions implements ToolVersions {
  versions: Record<string, string> = {};

  async version(_tool: CatalogueTool, command: string): Promise<string | undefined> {
    return this.versions[command];
  }
}
