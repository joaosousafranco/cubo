#!/usr/bin/env node
// How much the office writes while an agent streams: the real TranscriptBook (packages/core-api/dist) records 1,000
// message chunks into a transcript that already holds about 1 MB, over a store that counts each save and the bytes it
// would write (as JsonFile writes them today: indented JSON of the whole transcript).
// Usage: node scripts/perf/transcript-io.mjs
import { corePackage, dist } from './lib/context.mjs';
import { mb, runWhenMain } from './lib/report.mjs';

const CHUNKS = 1_000;
const STARTING_BYTES = 1_000_000;

/** About 1 MB of earlier conversation: agent messages and tool calls. */
function earlier() {
  const entries = [];
  let size = 0;
  while (size < STARTING_BYTES) {
    const index = entries.length;
    const entry =
      index % 2 === 0
        ? {
            kind: 'agent',
            id: `old-${index}`,
            text: 'x'.repeat(300),
            at: '2026-11-02T09:00:00.000Z',
          }
        : {
            kind: 'tool',
            id: `old-${index}`,
            title: 'Read a file',
            toolKind: 'read',
            status: 'completed',
            output: 'y'.repeat(200),
            diffs: [],
            locations: [],
            at: '2026-11-02T09:00:00.000Z',
          };
    entries.push(entry);
    size += JSON.stringify(entry).length;
  }
  return entries;
}

export async function measure() {
  corePackage('reflect-metadata');
  const { TranscriptBook } = dist('domain/services/transcript-book/TranscriptBook');
  const { Transcript } = corePackage('@cubo/contract/kernel/Transcript');
  const counted = { writes: 0, bytes: 0 };
  const store = {
    load: async () => [earlier(), undefined],
    save: async (_floorId, _id, entries) => {
      counted.writes += 1;
      counted.bytes += Buffer.byteLength(JSON.stringify(entries, null, 2));
      return [undefined, undefined];
    },
    remove: async () => [undefined, undefined],
  };
  let ids = 0;
  const book = new TranscriptBook(
    store,
    { publish: () => undefined },
    { now: () => new Date().toISOString() },
    { newId: (kind) => `${kind}-${++ids}` },
    new Transcript(),
  );
  await book.read('perf-floor', 'perf-task');
  const started = performance.now();
  for (let chunk = 1; chunk <= CHUNKS; chunk++) {
    book.record('perf-floor', 'perf-task', {
      type: 'message',
      role: 'agent',
      messageId: 'streamed',
      text: `Chunk ${chunk} of the answer. `,
    });
  }
  // Waits for TranscriptBook's own timers too, for a version that saves later rather than at once.
  await new Promise((resolve) => setTimeout(resolve, 0));
  await book.flush();
  const elapsed = performance.now() - started;
  // No write at all means the store was never reached: fewer writes is the goal, none is a broken measurement.
  if (counted.writes === 0)
    throw new Error('TranscriptBook saved nothing for 1,000 chunks: the measurement is broken.');
  return {
    metrics: { 'transcript.writes.per1000chunks': counted.writes },
    lines: [
      `${CHUNKS} streamed chunks into a ${mb(STARTING_BYTES)} transcript: ${counted.writes} writes, ${mb(counted.bytes)} written.`,
    ],
    timings: { 'transcript.record1000chunks.ms': elapsed },
  };
}

await runWhenMain(import.meta.url, measure);
