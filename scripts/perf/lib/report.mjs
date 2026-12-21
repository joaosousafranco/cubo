// biome-ignore-all lint/suspicious/noConsole: a command-line script prints its report.
// What every measurement script shares: a `measure()` gives `{ metrics, lines, timings }`, where `metrics` holds the
// budgeted numbers by key, `lines` the detail to print, and `timings` numbers in ms that are printed but never gated.
import { pathToFileURL } from 'node:url';

export const kb = (bytes) => `${(bytes / 1024).toFixed(1)} KB`;
export const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** A value in the unit it is budgeted in, for a person to read. */
export function shown(value, unit) {
  if (value === undefined) return '—';
  if (unit === 'bytes') return value >= 1024 * 1024 ? mb(value) : kb(value);
  if (unit === 'ms') return `${Math.round(value)} ms`;
  return value.toLocaleString('en');
}

/** Rows as a table, columns padded to their widest cell. */
export function table(header, rows) {
  const widths = header.map((_, column) =>
    Math.max(...[header, ...rows].map((row) => String(row[column]).length)),
  );
  const line = (row) =>
    row
      .map((cell, column) => String(cell).padEnd(widths[column]))
      .join('  ')
      .trimEnd();
  return [line(header), widths.map((width) => '-'.repeat(width)).join('  '), ...rows.map(line)];
}

/** When the script is the one Node ran, measures and prints; `measure(args)` takes the command line's arguments. */
export async function runWhenMain(moduleUrl, measure) {
  if (moduleUrl !== pathToFileURL(process.argv[1] ?? '').href) return;
  try {
    const { metrics, lines, timings = {} } = await measure(process.argv.slice(2));
    for (const line of lines) console.log(line);
    console.log('');
    for (const [key, value] of Object.entries(metrics)) console.log(`${key} = ${value}`);
    for (const [key, value] of Object.entries(timings))
      console.log(`${key} = ${Math.round(value)} ms (not gated)`);
    process.exit(0);
  } catch (error) {
    console.error(error instanceof Error ? error.stack : error);
    process.exit(2);
  }
}
