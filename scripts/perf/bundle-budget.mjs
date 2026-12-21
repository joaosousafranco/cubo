#!/usr/bin/env node
// The console's JavaScript as the browser downloads it, gzipped in memory: the initial chunk (what index.html loads),
// every lazy chunk, and the total. Reads packages/console/dist, so build first.
// Usage: node scripts/perf/bundle-budget.mjs [--by-package]
// --by-package also attributes the initial chunk's bytes to the packages they come from, through a source map: it
// builds the console once more, with source maps, into a temporary folder (the real dist is left as it is).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

import { ROOT } from './lib/office.mjs';
import { kb, runWhenMain, table } from './lib/report.mjs';

const CONSOLE = join(ROOT, 'packages/console');
const DIST = join(CONSOLE, 'dist');

/** The chunks index.html loads at once: its module script and the chunks it preloads. */
function initialChunks(dist) {
  const html = readFileSync(join(dist, 'index.html'), 'utf8');
  const sources = [...html.matchAll(/<script[^>]*\bsrc="\/?([^"]+\.js)"/g)].map(
    (match) => match[1],
  );
  const preloads = [
    ...html.matchAll(/<link[^>]*rel="modulepreload"[^>]*href="\/?([^"]+\.js)"/g),
  ].map((match) => match[1]);
  return new Set([...sources, ...preloads].map((path) => path.replace(/^assets\//, '')));
}

function chunksOf(dist) {
  const assets = join(dist, 'assets');
  if (!existsSync(assets)) throw new Error(`${assets} is missing: run npm run build first.`);
  const initial = initialChunks(dist);
  return readdirSync(assets)
    .filter((name) => name.endsWith('.js'))
    .map((name) => {
      const content = readFileSync(join(assets, name));
      return {
        name,
        initial: initial.has(name),
        bytes: content.length,
        gz: gzipSync(content).length,
      };
    })
    .sort((a, b) => Number(b.initial) - Number(a.initial) || b.gz - a.gz);
}

/** The initial chunk's bytes by the package they come from, as its source map says. */
function byPackage() {
  const out = mkdtempSync(join(tmpdir(), 'cubo-perf-bundle-'));
  try {
    execFileSync(
      'npx',
      ['vite', 'build', '--sourcemap', '--emptyOutDir', '--outDir', out, '--logLevel', 'error'],
      {
        cwd: CONSOLE,
        stdio: 'inherit',
        shell: process.platform === 'win32',
      },
    );
    const { SourceMapConsumer } = createRequire(join(CONSOLE, 'package.json'))('source-map-js');
    const [name] = initialChunks(out);
    const path = join(out, 'assets', name);
    const lines = readFileSync(path, 'utf8').split('\n');
    const consumer = new SourceMapConsumer(JSON.parse(readFileSync(`${path}.map`, 'utf8')));
    const bytes = new Map();
    const keyOf = (source) => {
      if (!source) return '(unmapped)';
      const pkg = source.match(/node_modules\/((?:@[^/]+\/)?[^/]+)/);
      if (pkg) return pkg[1];
      const own = source.match(/src\/(ui\/[^/]+\/[^/]+|[^/]+\/[^/]+)/);
      return own ? `console:${own[1]}` : source.replace(/^.*\/packages\//, '');
    };
    const add = (source, count) =>
      bytes.set(keyOf(source), (bytes.get(keyOf(source)) ?? 0) + count);
    let previous;
    consumer.eachMapping((mapping) => {
      if (previous && previous.line === mapping.generatedLine)
        add(previous.source, mapping.generatedColumn - previous.column);
      else if (previous) add(previous.source, lines[previous.line - 1].length - previous.column);
      previous = {
        line: mapping.generatedLine,
        column: mapping.generatedColumn,
        source: mapping.source,
      };
    });
    const total = [...bytes.values()].reduce((sum, value) => sum + value, 0);
    return [
      '',
      `Initial chunk by package (${name}, uncompressed):`,
      ...table(
        ['package', 'size', 'share'],
        [...bytes.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 30)
          .map(([key, value]) => [key, kb(value), `${((100 * value) / total).toFixed(1)}%`]),
      ),
    ];
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

export async function measure(args = []) {
  const chunks = chunksOf(DIST);
  const initial = chunks.filter((chunk) => chunk.initial);
  const sum = (list, key) => list.reduce((total, chunk) => total + chunk[key], 0);
  const lines = [
    `Console JavaScript (${chunks.length} chunks):`,
    ...table(
      ['chunk', 'loaded', 'size', 'gzip'],
      chunks.map((chunk) => [
        chunk.name,
        chunk.initial ? 'initial' : 'lazy',
        kb(chunk.bytes),
        kb(chunk.gz),
      ]),
    ),
    `initial: ${kb(sum(initial, 'gz'))} gzip (${kb(sum(initial, 'bytes'))}); total: ${kb(sum(chunks, 'gz'))} gzip`,
    ...(args.includes('--by-package') ? byPackage() : []),
  ];
  return {
    metrics: { 'bundle.initial.gz': sum(initial, 'gz'), 'bundle.total.gz': sum(chunks, 'gz') },
    lines,
  };
}

await runWhenMain(import.meta.url, measure);
