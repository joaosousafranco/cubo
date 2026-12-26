import { Injectable } from '@nestjs/common';

/** The archive family a Debian-based system takes its packages from. */
export type ArchiveFamily = 'debian' | 'ubuntu';

/** What an os-release file says of the system. */
export type Distribution = {
  readonly id: string;
  readonly idLike: readonly string[];
  /** `ubuntu` or `debian` when the system is, or is based on, one of them; else nothing: the office cannot install here. */
  readonly archive?: ArchiveFamily;
};

/** Reads the contents of an os-release file it is given: KEY=value lines, the value bare or in single or double quotes. */
@Injectable()
export class OsRelease {
  parse(contents: string): Distribution {
    const values = new Map<string, string>();
    for (const line of contents.split(/\r?\n/)) {
      const match = /^\s*([A-Z][A-Z0-9_]*)=(.*)$/.exec(line);
      if (match?.[1] !== undefined && match[2] !== undefined) {
        values.set(match[1], this.unquote(match[2].trim()));
      }
    }
    const id = (values.get('ID') ?? '').toLowerCase();
    const idLike = (values.get('ID_LIKE') ?? '').toLowerCase().split(/\s+/).filter(Boolean);
    const family = [id, ...idLike];
    // A system based on both (Mint, Pop) takes its packages from Ubuntu's archive.
    const archive = family.includes('ubuntu')
      ? 'ubuntu'
      : family.includes('debian')
        ? 'debian'
        : undefined;
    return archive ? { id, idLike, archive } : { id, idLike };
  }

  private unquote(value: string): string {
    const quote = value[0];
    return (quote === '"' || quote === "'") && value.length > 1 && value.endsWith(quote)
      ? value.slice(1, -1)
      : value;
  }
}
