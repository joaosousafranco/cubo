// The texts the screens show, read from the console's own dictionaries, so the scene scripts name buttons the way the
// screen does in each language and follow any renaming.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const I18N = new URL('../../../packages/console/src/ui/i18n/', import.meta.url);

const flatten = (tree, path = '') =>
  Object.entries(tree).flatMap(([key, value]) =>
    typeof value === 'string' ? [[`${path}${key}`, value]] : flatten(value, `${path}${key}.`),
  );

/** The dictionary of a language (`en` or `pt`) as a flat object of dotted keys; the docs copy is left out. */
export async function loadLabels(language) {
  const file = language === 'pt' ? 'pt.ts' : 'en.ts';
  const source = readFileSync(new URL(file, I18N), 'utf8')
    .replace(/^import .*$/gm, '')
    .replace(/^\s*docs: docs(En|Pt),\s*$/m, '')
    .replace(/^export (const \w+)(: Dictionary)? =/m, 'const dictionary =')
    .replace(/^export type .*$/gm, '');
  const folder = mkdtempSync(join(tmpdir(), 'cubo-labels-'));
  const module = join(folder, 'dictionary.mjs');
  writeFileSync(module, `${source}\nexport default dictionary;\n`);
  const { default: dictionary } = await import(pathToFileURL(module).href);
  return Object.fromEntries(flatten(dictionary));
}
