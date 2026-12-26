import type { CatalogueTool } from '../models/ToolCatalogue';

/** Asks a tool of the catalogue its version. */
export abstract class ToolVersions {
  /**
   * The version the tool says it is, read with the catalogue's fixed arguments; nothing when the catalogue has none for
   * it, it did not answer in time, or what it said holds no version.
   */
  abstract version(tool: CatalogueTool, command: string): Promise<string | undefined>;
}
