import { Injectable } from '@nestjs/common';

/** Makes the desktop app's own executable run a script as plain Node.js. */
export const ELECTRON_RUN_AS_NODE = 'ELECTRON_RUN_AS_NODE';

/**
 * The Node.js the office runs its scripts with: its own. Inside the desktop app that executable is the app's, which runs
 * scripts as Node.js only when it is told to.
 */
@Injectable()
export class NodeRuntime {
  protected readonly versions: Readonly<Record<string, string | undefined>> = process.versions;
  protected readonly execPath: string = process.execPath;
  protected readonly environment: NodeJS.ProcessEnv = process.env;

  /** The program to start. */
  get command(): string {
    return this.execPath;
  }

  /** What a script's environment needs on top of the office's. */
  get env(): Readonly<Record<string, string>> {
    return this.versions['electron'] ? { [ELECTRON_RUN_AS_NODE]: '1' } : {};
  }

  /**
   * The desktop app starts the office with the marker set. Removed at start so that the agents and terminals the office
   * starts do not inherit it: any desktop app a user starts from a Cubo terminal would otherwise run as Node.js.
   */
  forgetElectronMarker(): void {
    delete this.environment[ELECTRON_RUN_AS_NODE];
  }
}
