/** How the office was asked to start, from its command line and environment. */
export type StartupSettings = {
  readonly port: number;
  readonly host: string;
  readonly open: boolean;
  readonly dev: boolean;
  readonly help: boolean;
  readonly dataDir: string;
};
