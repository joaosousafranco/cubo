import type { CatalogueTool, PackageManager } from './ToolCatalogue';

/** What the office is asked to find a way to install: the tool, the package id each manager gives it, and the catalogue's entry when it has one. */
export type PackageRequest = {
  readonly tool: string;
  /** The ids the agent named; a manager without one uses the tool's name. */
  readonly ids: Readonly<Partial<Record<PackageManager, string>>>;
  readonly known?: CatalogueTool;
};
