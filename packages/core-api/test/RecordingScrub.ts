import { realpathSync } from 'node:fs';
import { homedir, hostname, tmpdir, userInfo } from 'node:os';

export type MachineNames = {
  readonly user: string;
  readonly host: string;
  readonly home: string;
  readonly temp: readonly string[];
};

/**
 * Writes a recording of a real office as JSON without this machine's user name, host and folders: what is recorded is
 * committed to a public repository.
 */
export class RecordingScrub {
  private readonly replacements: ReadonlyArray<readonly [RegExp, string]>;

  constructor(machine: MachineNames = RecordingScrub.thisMachine()) {
    const folders: Array<readonly [string, string]> = [
      ...machine.temp.map((path) => [path.replace(/[/\\]$/, ''), '/tmp'] as const),
      [machine.home, '/home/user'],
    ];
    const names: Array<readonly [string, string]> = [
      [machine.host, 'host'],
      [machine.host.split('.')[0] ?? '', 'host'],
      [machine.user, 'user'],
    ];
    this.replacements = [
      // Longest first: one folder may hold another.
      ...folders
        .filter(([path]) => path.length > 1)
        .sort(([a], [b]) => b.length - a.length)
        .map(([path, neutral]) => [new RegExp(this.literal(path), 'gi'), neutral] as const),
      ...names
        .filter(([name]) => name.length > 0)
        .map(
          ([name, neutral]) =>
            [new RegExp(`(?<![a-z0-9])${this.literal(name)}(?![a-z0-9])`, 'gi'), neutral] as const,
        ),
    ];
  }

  json(recording: unknown): string {
    return JSON.stringify(
      recording,
      (_key, value: unknown) => (typeof value === 'string' ? this.text(value) : value),
      2,
    );
  }

  private text(value: string): string {
    return this.replacements.reduce(
      (text, [found, neutral]) => text.replace(found, neutral),
      value,
    );
  }

  private literal(text: string): string {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  private static thisMachine(): MachineNames {
    return {
      user: userInfo().username,
      host: hostname(),
      home: homedir(),
      temp: [tmpdir(), realpathSync(tmpdir())],
    };
  }
}
