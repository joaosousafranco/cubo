// The made-up text and transcripts of the reference office. Its 20 closed tasks' transcripts (50 to 2,000 entries, about
// 8 MB) are not committed: copyReferenceOffice() writes them from scripts/perf/fixtures/closed-transcripts.json, which
// names each task, its entry count and its first entry's time.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const WORDS =
  'the cart totals are wrong when a coupon applies twice so we read the pricing module and its tests then fix the rounding'.split(
    ' ',
  );

/** A deterministic sentence of `length` words, the `seed`th. */
export const sentence = (seed, length) =>
  Array.from({ length }, (_, index) => WORDS[(seed * 7 + index * 3) % WORDS.length]).join(' ');

/** A made-up transcript of `count` entries, the mix a coding turn has: messages, tool calls, a few notices. */
export function transcript(count, start) {
  const entries = [];
  for (let index = 0; index < count; index++) {
    const at = new Date(start + index * 1_500).toISOString();
    const id = `e-${index}`;
    const turnStart = index % 25 === 0;
    if (turnStart) entries.push({ kind: 'user', id, text: sentence(index, 24), at });
    else if (index % 5 === 0)
      entries.push({ kind: 'agent', id, text: sentence(index, 60), at, messageId: `m-${index}` });
    else if (index % 11 === 0) entries.push({ kind: 'thought', id, text: sentence(index, 30), at });
    else if (index % 97 === 0)
      entries.push({ kind: 'notice', id, severity: 'info', text: sentence(index, 12), at });
    else
      entries.push({
        kind: 'tool',
        id,
        title: `Read src/pricing/Rule${index % 40}.ts`,
        toolKind: index % 3 === 0 ? 'execute' : 'read',
        status: 'completed',
        output: sentence(index, 40),
        diffs: [],
        locations: [`src/pricing/Rule${index % 40}.ts`],
        at,
      });
  }
  return entries;
}

/** Where a task's transcript lives in an office data folder. */
export const transcriptPath = (dataDir, floorId, taskId) =>
  join(dataDir, 'floors', floorId, 'tasks', taskId, 'transcript.json');

/** Writes each transcript `manifestPath` names into the office data folder `dataDir`. */
export async function writeClosedTranscripts(dataDir, manifestPath) {
  const closed = JSON.parse(await readFile(manifestPath, 'utf8'));
  for (const { floorId, taskId, entries, start } of closed) {
    const path = transcriptPath(dataDir, floorId, taskId);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, JSON.stringify(transcript(entries, Date.parse(start))));
  }
  return closed.length;
}
