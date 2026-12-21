#!/usr/bin/env node
// How big the office's snapshot is: the built server boots on a copy of the reference office (and on an empty one, for
// comparison), and /api/snapshot is read as the console reads it. Total bytes, gzip, and bytes per slice.
// Usage: node scripts/perf/snapshot-size.mjs
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

import { bootOffice, copyReferenceOffice } from './lib/office.mjs';
import { kb, runWhenMain, table } from './lib/report.mjs';

async function snapshotOf(dataDir) {
  const office = await bootOffice(dataDir);
  try {
    const started = performance.now();
    const text = await (await office.get('/api/snapshot')).text();
    return { text, ms: performance.now() - started };
  } finally {
    await office.stop();
  }
}

export async function measure() {
  const reference = await copyReferenceOffice();
  const emptyDir = await mkdtemp(join(tmpdir(), 'cubo-perf-empty-'));
  try {
    const { text, ms } = await snapshotOf(reference.dataDir);
    const empty = await snapshotOf(emptyDir);
    const bytes = Buffer.byteLength(text);
    const slices = Object.entries(JSON.parse(text))
      .map(([key, value]) => [key, Buffer.byteLength(JSON.stringify(value))])
      .sort((a, b) => b[1] - a[1]);
    return {
      metrics: { 'snapshot.reference.bytes': bytes },
      lines: [
        `Reference office snapshot: ${kb(bytes)} (${kb(gzipSync(text).length)} gzip); empty office: ${kb(Buffer.byteLength(empty.text))}.`,
        ...table(
          ['slice', 'size', 'share'],
          slices.map(([key, size]) => [key, kb(size), `${((100 * size) / bytes).toFixed(1)}%`]),
        ),
      ],
      timings: { 'snapshot.reference.read.ms': ms },
    };
  } finally {
    await reference.dispose();
    await rm(emptyDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}

await runWhenMain(import.meta.url, measure);
