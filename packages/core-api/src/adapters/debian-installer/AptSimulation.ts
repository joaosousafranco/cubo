import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { InstallFailure } from '../../domain/models/InstallFailure';
import type { ProgramOutput } from '../../domain/ports/ProgramRunner';

/** A package an install would unpack: the one asked for, or one it brings. */
export type AptPackage = { readonly name: string; readonly version: string };

/** One the simulation would unpack, with each archive its line names for it, as `Label:version/suite`. */
export type AptUnpacked = AptPackage & { readonly archives: readonly string[] };

/** `0 upgraded, 1 newly installed, 0 to remove and 3 not upgraded.`, with the two counts apt adds only when above zero. */
const SUMMARY =
  /^(\d+) upgraded, (\d+) newly installed, (?:(\d+) reinstalled, )?(?:(\d+) downgraded, )?(\d+) to remove\b/m;

/**
 * `Inst jq [1.6-2] (1.7.1-3 Ubuntu:24.04/noble [amd64])`: the name, then the version it would unpack, then the archives
 * that offer it (more than one is comma-separated) and the architecture.
 */
const UNPACKED =
  /^Inst ([a-z0-9][a-z0-9+.-]*(?::[a-z0-9-]+)?) (?:\[[^\]]*\] )?\(([^\s)]+) ([^)]*)\)/;

/** Reads what `apt-get --simulate` says an install would do. What it cannot read in full is not guessed at. */
export class AptSimulation {
  /** The packages the install would unpack, when it removes none and every one is named. */
  packages(output: ProgramOutput): Result<readonly AptUnpacked[], InstallFailure> {
    if (output.code !== 0) {
      const removes = /remove is disabled|need to be removed/i.test(output.stderr);
      return Fail(new InstallFailure(removes ? 'would-remove' : 'unchecked'));
    }
    const lines = output.stdout.split(/\r?\n/);
    const summary = SUMMARY.exec(output.stdout);
    if (lines.some((line) => /^(Remv|Purg) /.test(line)) || Number(summary?.[5] ?? 0) > 0) {
      return Fail(new InstallFailure('would-remove'));
    }
    if (!summary) return Fail(new InstallFailure('unchecked'));
    const counted = summary.slice(1, 5).reduce((sum, count) => sum + Number(count ?? 0), 0);
    const unpacked = lines.filter((line) => line.startsWith('Inst '));
    const packages = unpacked.flatMap((line) => {
      const [, name, version, rest] = UNPACKED.exec(line) ?? [];
      if (!name || !version || rest === undefined) return [];
      const archives = rest.replace(/\s*\[[^\]]*\]$/, '').split(/,\s*/);
      return [{ name, version, archives }];
    });
    if (packages.length !== unpacked.length || packages.length !== counted) {
      return Fail(new InstallFailure('unchecked'));
    }
    return Ok(packages);
  }
}
