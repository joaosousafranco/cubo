#!/usr/bin/env node
// biome-ignore-all lint/suspicious/noConsole: a command-line script prints its report.
// What the office sends one open console while it works: the built server boots on a copy of the reference office, with
// the fake ACP agent as its harness, and one WebSocket listens on /api/events. A task's agent streams 200 message
// chunks, 20 tool calls and 20 usage updates (FAKE_ACP_STREAM), 100 ms apart; then a terminal runs 20 echo commands.
// Prints the messages by type, the bytes, the full snapshots, the largest message and the server's flush times.
// Usage: node scripts/perf/event-traffic.mjs [--trace]   (--trace prints when each message came, but transcripts)
import { bootOffice, copyReferenceOffice, waitFor } from './lib/office.mjs';
import { kb, runWhenMain, table } from './lib/report.mjs';

const STREAM = '200,20,20';
/** Longer than the hub's 50 ms batch, so each update goes out on its own and the counts do not depend on timing. */
const STREAM_MS = '100';
const ECHOES = 20;
const QUIET_MS = 500;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The value at the `share` point of the sorted numbers. */
const percentile = (sorted, share) =>
  sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))];

/** The server's flush times, from a debug line naming a flush and its milliseconds (P7 adds it). */
function flushTimes(output) {
  return [...output.matchAll(/flush\D{0,40}?([\d.]+)\s*ms/gi)]
    .map((match) => Number(match[1]))
    .sort((a, b) => a - b);
}

function listen(office, trace) {
  const messages = [];
  const socket = new WebSocket(
    `${office.base.replace('http', 'ws')}/api/events?token=${office.token}`,
  );
  socket.addEventListener('message', (event) => {
    const text = String(event.data);
    let type = '(not JSON)';
    try {
      type = JSON.parse(text).type ?? '(no type)';
    } catch {}
    messages.push({ type, bytes: Buffer.byteLength(text), at: performance.now() });
    if (trace && type !== 'transcript')
      console.error(`  ${Math.round(performance.now())} ms  ${type}`);
  });
  const opened = new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', () => reject(new Error('The event stream did not open.')), {
      once: true,
    });
  });
  /** Waits until nothing came for `QUIET_MS`: the office's changes of one step go out apart from the next step's. */
  const settle = () =>
    waitFor(() => (performance.now() - (messages.at(-1)?.at ?? 0) >= QUIET_MS ? true : undefined), {
      what: 'the event stream to go quiet',
    });
  return { messages, opened, settle, close: () => socket.close() };
}

export async function measure(args = []) {
  const trace = args.includes('--trace');
  const step = (name) => trace && console.error(`${Math.round(performance.now())} ms  -- ${name}`);
  const reference = await copyReferenceOffice();
  // A plain POSIX shell for the terminal: a person's shell setup (prompt themes that set window titles) changes the count.
  const shell = process.platform === 'win32' ? {} : { SHELL: '/bin/sh', ENV: '' };
  let office;
  try {
    office = await bootOffice(reference.dataDir, {
      env: { LOG_LEVELS: 'warn,error,fatal,debug', ...shell },
    });
    const snapshot = await (await office.get('/api/snapshot')).json();
    const harness = snapshot.harnesses.find((each) => each.name === 'Fake agent');
    if (!harness)
      throw new Error('The reference office has no "Fake agent" harness: generate it again.');
    const floor = snapshot.floors[0];
    const person = snapshot.staff.find((member) => member.floorId === floor.id);
    await office.run('harnesses.setEnvironment', {
      harnessId: harness.id,
      env: { FAKE_ACP_STREAM: STREAM, FAKE_ACP_STREAM_MS: STREAM_MS },
    });

    const stream = listen(office, trace);
    await stream.opened;
    await waitFor(() => (stream.messages.length > 0 ? true : undefined), {
      what: 'the first snapshot',
    });
    await stream.settle();
    const started = performance.now();

    step('start the task');
    const { task } = await office.run('tasks.create', {
      floorId: floor.id,
      prompt: 'Stream a long answer.',
      target: { kind: 'person', staffId: person.id },
      finishOnItsOwn: false,
    });
    await waitFor(
      async () => {
        const now = await (await office.get('/api/snapshot')).json();
        const view = now.tasks.find((each) => each.id === task.id);
        return view?.status === 'idle' && view.turns >= 1 ? view : undefined;
      },
      { what: 'the streaming turn to end', timeoutMs: 120_000 },
    );
    const turnMs = performance.now() - started;
    await stream.settle();

    step('open a terminal');
    const tab = await office.run('terminals.open', { floorId: floor.id, cols: 120, rows: 30 });
    const tabId = tab.id ?? tab.tabId;
    for (let index = 1; index <= ECHOES; index++) {
      await office.run('terminals.write', { tabId, data: `echo perf ${index}\r` });
      await sleep(50);
    }
    await stream.settle();
    step('close the terminal');
    await office.run('terminals.close', { tabId });
    await sleep(QUIET_MS);
    await stream.settle();
    stream.close();

    const { messages } = stream;
    const byType = new Map();
    for (const message of messages) {
      const seen = byType.get(message.type) ?? { count: 0, bytes: 0 };
      byType.set(message.type, { count: seen.count + 1, bytes: seen.bytes + message.bytes });
    }
    const total = messages.reduce((sum, message) => sum + message.bytes, 0);
    const largest = messages.reduce(
      (top, message) => (message.bytes > top.bytes ? message : top),
      messages[0],
    );
    const snapshots = byType.get('snapshot')?.count ?? 0;
    const flushes = flushTimes(office.output());
    const timings = { 'events.turn.ms': turnMs };
    if (flushes.length > 0) {
      timings['events.flush.p50.ms'] = percentile(flushes, 0.5);
      timings['events.flush.p95.ms'] = percentile(flushes, 0.95);
    }
    return {
      metrics: { 'events.reference.bytes': total, 'events.reference.snapshots': snapshots },
      lines: [
        `Event stream while a turn streams ${STREAM} (chunks,tools,usage) and a terminal runs ${ECHOES} echoes:`,
        ...table(
          ['type', 'messages', 'bytes'],
          [...byType.entries()]
            .sort((a, b) => b[1].bytes - a[1].bytes)
            .map(([type, seen]) => [type, seen.count, kb(seen.bytes)]),
        ),
        `${messages.length} messages, ${kb(total)} in all; ${snapshots} full snapshots; largest: ${largest.type}, ${kb(largest.bytes)}.`,
        flushes.length > 0
          ? `Server flushes: ${flushes.length}, p50 ${percentile(flushes, 0.5)} ms, p95 ${percentile(flushes, 0.95)} ms.`
          : 'Server flush times: not logged yet (P7 adds the debug line).',
      ],
      timings,
    };
  } finally {
    await office?.stop();
    await reference.dispose();
  }
}

await runWhenMain(import.meta.url, measure);
