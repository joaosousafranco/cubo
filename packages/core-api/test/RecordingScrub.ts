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
 * committed to a public repository. A terminal can split a name over two chunks or colour part of it, so it throws rather
 * than write one whose output still shows a name.
 */
export class RecordingScrub {
  /** A terminal's title or link: text of its own, which the screen does not show among the rest. */
  private static readonly TITLE = '\\u001b\\][^\\u0007\\u001b]*(?:\\u0007|\\u001b\\\\)';

  /** A terminal's control sequences: they end in a letter, which must not hide the name that follows. */
  private static readonly ESCAPE =
    `${RecordingScrub.TITLE}|\\u001b(?:\\[[0-9;?<>=]*[ -/]*[@-~]|[()][a-z0-9]|.)`;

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
    const start = '(?:(?<![a-z0-9])|(?<=\\u001b\\[[0-9;?<>=]*[a-z])|(?<=\\u001b[()][a-z0-9]))';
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
            [new RegExp(`${start}${this.literal(name)}(?![a-z0-9])`, 'gi'), neutral] as const,
        ),
    ];
  }

  json(recording: unknown): string {
    const output = new Map<unknown, string>();
    const written = JSON.stringify(
      recording,
      (_key, value: unknown) => {
        if (typeof value === 'string') return this.text(value);
        if (this.isOutput(value)) {
          output.set(value.tabId, `${output.get(value.tabId) ?? ''}${value.data}`);
        }
        return value;
      },
      2,
    );
    if ([...output.values()].some((shown) => this.names(shown))) {
      throw new Error('The recording still names this machine');
    }
    return written;
  }

  /** Whether a terminal's output holds a name, in one of its titles or once its control sequences are gone. */
  private names(output: string): boolean {
    const titles = output.match(new RegExp(RecordingScrub.TITLE, 'g')) ?? [];
    if (titles.some((title) => this.text(title) !== title)) return true;
    const escapes = new RegExp(RecordingScrub.ESCAPE, 'gi');
    // Gone or blank: a sequence may sit inside a name, or stand between it and the word before.
    return ['', ' '].some((gap) => {
      const shown = output.replace(escapes, gap);
      return this.text(shown) !== shown;
    });
  }

  private isOutput(value: unknown): value is { readonly tabId: unknown; readonly data: string } {
    return (
      typeof value === 'object' &&
      value !== null &&
      'tabId' in value &&
      'data' in value &&
      typeof value.data === 'string'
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
