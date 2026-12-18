import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import {
  ALL_CHECKS,
  MAX_PLAYBOOK_STEPS,
  MAX_SEND_BACKS,
  PLAYBOOK_FLOORS,
  type PlaybookFloors,
  type PlaybookRecord,
  type PlaybookStep,
  type TaskPlaybook,
} from '#shared/kernel/Playbooks';

import { frontmatter } from '../library/Skill';
import { InvalidPlaybookFailure } from './failures/InvalidPlaybookFailure';

export const MAX_PLAYBOOK_TEXT = 50_000;
const PLAYBOOK_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_ID = 64;
const MAX_TITLE = 60;
const MAX_DESCRIPTION = 300;
const MAX_GATE = 80;
/** How much of what the person before said the next one reads. */
export const MAX_HANDOVER = 4000;
const DEFAULT_SEND_BACKS = 2;

/**
 * A way of working named once, kept in the library as a `PLAYBOOK.md`: its steps, who does each (an agent type, or you),
 * what must be true to move on (a gate: a check from the floor's rules), and how many times a failing gate sends the work
 * back before it comes to you.
 */
export type Playbook = {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly floors: PlaybookFloors;
  /** How many times a failing gate sends work back before it comes to you. */
  readonly sendBack: number;
  readonly steps: readonly PlaybookStep[];
  /** The whole PLAYBOOK.md, as written. */
  readonly text: string;
  readonly builtIn: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
};

export type PlaybookManifest = Pick<Playbook, 'id' | 'title' | 'description' | 'floors' | 'sendBack' | 'steps'>;

function invalid<T>(message: string): Result<T, InvalidPlaybookFailure> {
  return Fail(new InvalidPlaybookFailure(message));
}

const isFloors = (value: string): value is PlaybookFloors => PLAYBOOK_FLOORS.some((floors) => floors === value);

/** Reads a step's section: its title from the heading, then `Who:` and `Gate:` lines, then its instructions. */
function readStep(
  heading: string,
  lines: readonly string[],
  agentTypeIds: readonly string[],
): Result<PlaybookStep, InvalidPlaybookFailure> {
  const title = heading.replace(/^\d+[.)]\s*/, '').trim();
  if (!title || title.length > MAX_TITLE) return invalid(`A step's title has 1 to ${MAX_TITLE} characters.`);
  const fields = new Map<string, string>();
  let start = 0;
  for (const line of lines) {
    const field = /^(who|gate):\s*(.*)$/i.exec(line.trim());
    if (field) fields.set(field[1]!.toLowerCase(), field[2]!.trim());
    else if (line.trim()) break;
    start += 1;
  }
  const who = fields.get('who') ?? '';
  if (!who) return invalid(`Say who does "${title}": an agent type's id, or "you".`);
  if (who.toLowerCase() !== 'you' && !agentTypeIds.includes(who)) {
    return invalid(`"${title}" is for "${who}", which is not an agent type of the office.`);
  }
  const gate = fields.get('gate');
  if (gate !== undefined && (!gate || gate.length > MAX_GATE)) {
    return invalid(`A gate names a check of the floor's rules in 1 to ${MAX_GATE} characters, or "${ALL_CHECKS}".`);
  }
  return Ok({
    title,
    who: who.toLowerCase() === 'you' ? { kind: 'you' } : { kind: 'agentType', agentTypeId: who },
    ...(gate ? { gate } : {}),
    instructions: lines.slice(start).join('\n').trim(),
  });
}

/**
 * Reads a PLAYBOOK.md: frontmatter with its id (`name`), `title`, `description`, the `floors` it is for and how many times
 * a failing gate sends work back (`send-back`), then a `## ` section per step.
 */
export function parsePlaybook(
  text: string,
  agentTypeIds: readonly string[],
): Result<PlaybookManifest, InvalidPlaybookFailure> {
  const source = text.replace(/^﻿/, '').replace(/\r\n/g, '\n');
  if (source.length > MAX_PLAYBOOK_TEXT) return invalid(`A playbook has at most ${MAX_PLAYBOOK_TEXT} characters.`);
  const lines = source.split('\n');
  const end = lines.indexOf('---', 1);
  if (lines[0] !== '---' || end < 0) {
    return invalid('A playbook starts with frontmatter between two "---" lines, with its name, title and description.');
  }
  const fields = frontmatter(lines.slice(1, end));
  const id = fields.get('name') ?? '';
  if (!PLAYBOOK_ID.test(id) || id.length > MAX_ID) {
    return invalid(`A playbook's name is its id: lower-case letters, digits and single hyphens, at most ${MAX_ID}.`);
  }
  const title = fields.get('title') || id;
  if (title.length > MAX_TITLE) return invalid(`A playbook's title has at most ${MAX_TITLE} characters.`);
  const description = fields.get('description') ?? '';
  if (!description || description.length > MAX_DESCRIPTION) {
    return invalid(`A playbook needs a description of what it is for, at most ${MAX_DESCRIPTION} characters.`);
  }
  const floors = fields.get('floors') || 'any';
  if (!isFloors(floors)) return invalid('Say the floors it is for as "any", "git" or "folder".');
  const sendBack = Number(fields.get('send-back') ?? DEFAULT_SEND_BACKS);
  if (!Number.isInteger(sendBack) || sendBack < 0 || sendBack > MAX_SEND_BACKS) {
    return invalid(`"send-back" is a whole number from 0 to ${MAX_SEND_BACKS}.`);
  }
  const sections: { heading: string; lines: string[] }[] = [];
  for (const line of lines.slice(end + 1)) {
    const heading = /^##\s+(.*)$/.exec(line);
    if (heading) sections.push({ heading: heading[1]!, lines: [] });
    else sections.at(-1)?.lines.push(line);
  }
  if (sections.length === 0 || sections.length > MAX_PLAYBOOK_STEPS) {
    return invalid(`A playbook has 1 to ${MAX_PLAYBOOK_STEPS} steps, each under a "## " heading.`);
  }
  const steps: PlaybookStep[] = [];
  for (const section of sections) {
    const [step, failure] = readStep(section.heading, section.lines, agentTypeIds);
    if (failure) return Fail(failure);
    steps.push(step);
  }
  if (steps[0]!.who.kind === 'you')
    return invalid('The first step is for an agent type: someone has to start the work.');
  return Ok({ id, title, description, floors, sendBack, steps });
}

/** The agent type that starts a playbook's work. */
export function firstType(playbook: Pick<Playbook, 'steps'>): string {
  const [first] = playbook.steps;
  return first?.who.kind === 'agentType' ? first.who.agentTypeId : '';
}

/** The agent type of the step under way; empty when the step is yours. */
export function stepType(playbook: Pick<TaskPlaybook, 'steps' | 'step'>): string {
  return firstType({ steps: playbook.steps.slice(playbook.step) });
}

/** Whether a task's playbook still moves the work on: the review desk leaves such a task alone. */
export function playbookUnderWay(task: { readonly playbook?: TaskPlaybook }): boolean {
  return task.playbook !== undefined && task.playbook.state !== 'done';
}

/** A task's playbook at its start: the first step under way. */
export function startPlaybook(playbook: Pick<Playbook, 'id' | 'title' | 'steps' | 'sendBack'>): TaskPlaybook {
  return {
    playbookId: playbook.id,
    title: playbook.title,
    steps: playbook.steps,
    step: 0,
    sentBack: 0,
    maxSendBacks: playbook.sendBack,
    state: 'running',
    done: [],
    touches: 0,
  };
}

const whoText = (step: PlaybookStep) => (step.who.kind === 'you' ? 'you' : step.who.agentTypeId);

const gateText = (gate: string) => (gate === ALL_CHECKS ? 'every check of the floor’s rules' : `“${gate}”`);

/** What the person of the step under way reads: the playbook, their step, and what the person before handed over. */
export function stepBrief(playbook: TaskPlaybook): string {
  const step = playbook.steps[playbook.step]!;
  const all = playbook.steps.map((each, index) => `${index + 1}. ${each.title} (${whoText(each)})`).join(', ');
  const lines = [
    `This task follows the playbook “${playbook.title}”: ${all}.`,
    `You do step ${playbook.step + 1} of ${playbook.steps.length}: ${step.title}.`,
  ];
  if (step.instructions) lines.push(step.instructions);
  if (playbook.handover) {
    const before = playbook.steps[playbook.step - 1]!;
    lines.push(`Whoever did “${before.title}” handed the work over with:\n${playbook.handover}`);
  }
  lines.push(
    step.gate
      ? `When your step is done, end your turn saying what you did: the office then checks ${gateText(step.gate)} and moves the work on, or sends it back to you. You need not run those checks first: run the tests that cover your step.`
      : 'When your step is done, end your turn saying what you did: the office then moves the work on.',
  );
  return lines.join('\n\n');
}

/** What goes back to the person when their step's gate did not pass. */
export function sentBackMessage(playbook: TaskPlaybook, output: string): string {
  const step = playbook.steps[playbook.step]!;
  return `The gate of “${step.title}” did not pass, so the work comes back to you (${playbook.sentBack} of ${playbook.maxSendBacks}):\n${output}\n\nFix it, then end your turn again.`;
}

type Moved = { readonly at: string; readonly staffId?: string; readonly handover?: string };

/** The step is done: it is recorded, and the next one is under way, or yours, or the playbook is done. */
function moveOn(playbook: TaskPlaybook, record: Omit<StepRecordInput, 'sentBack'>, moved: Moved): TaskPlaybook {
  const { blockedBy: _blocked, handover: _handover, ...rest } = playbook;
  const next = playbook.step + 1;
  const done = [
    ...playbook.done,
    {
      step: playbook.step,
      at: moved.at,
      sentBack: playbook.sentBack,
      ...(moved.staffId ? { staffId: moved.staffId } : {}),
      ...record,
    },
  ];
  const handover = moved.handover?.trim().slice(-MAX_HANDOVER);
  if (next >= playbook.steps.length) return { ...rest, done, sentBack: 0, state: 'done' };
  return {
    ...rest,
    done,
    step: next,
    sentBack: 0,
    state: playbook.steps[next]!.who.kind === 'you' ? 'yourStep' : 'running',
    ...(handover ? { handover } : {}),
  };
}

type StepRecordInput = {
  readonly sentBack: number;
  readonly gate?: { readonly passed: boolean; readonly output: string };
  readonly byYou?: boolean;
};

/** The step's gate passed, or it had none. */
export function gatePassed(
  playbook: TaskPlaybook,
  gate: { readonly passed: boolean; readonly output: string } | undefined,
  moved: Moved,
): TaskPlaybook {
  return moveOn(playbook, gate ? { gate } : {}, moved);
}

/** The step's gate failed: the work goes back to the person, or, once it went back as often as it may, comes to you. */
export function gateFailed(
  playbook: TaskPlaybook,
  output: string,
): { readonly playbook: TaskPlaybook; readonly sendBack: boolean } {
  if (playbook.sentBack < playbook.maxSendBacks) {
    return { playbook: { ...playbook, sentBack: playbook.sentBack + 1 }, sendBack: true };
  }
  return { playbook: playbookStuck(playbook, output), sendBack: false };
}

/** The work cannot go on without you: a gate kept failing, or the step cannot be done as written. */
export function playbookStuck(playbook: TaskPlaybook, reason: string): TaskPlaybook {
  return { ...playbook, state: 'blocked', blockedBy: reason, touches: playbook.touches + 1 };
}

/** What goes to the person when you send a step that kept failing back to them. */
export function sentBackAgainMessage(playbook: TaskPlaybook, reason: string): string {
  const step = playbook.steps[playbook.step]!;
  return `You sent “${step.title}” back, with ${playbook.maxSendBacks} more tries at its gate. It stopped at:\n${reason}\n\nFix it, then end your turn again.`;
}

/** You moved the work on: your step is done, or you let a step whose gate kept failing go on. */
export function movedOnByYou(playbook: TaskPlaybook, moved: Moved): TaskPlaybook {
  return moveOn(playbook, { byYou: true }, moved);
}

/** You sent a step whose gate kept failing back to its person, who has the same tries again. */
export function sentBackByYou(playbook: TaskPlaybook): TaskPlaybook {
  const { blockedBy: _blocked, ...rest } = playbook;
  return { ...rest, sentBack: 0, state: 'running' };
}

/** What the user picks to have the office choose the playbook for a new task, or none. */
export const AUTO_PLAYBOOK = 'auto';

/** Whether a playbook is for a floor: any floor, a git repository, or a plain folder. */
export function fitsFloor(playbook: Pick<Playbook, 'floors'>, floor: { readonly git?: unknown }): boolean {
  if (playbook.floors === 'any') return true;
  return (playbook.floors === 'git') === (floor.git !== undefined);
}

/** The office's question when it chooses a new task's playbook: which of these fits, if any. */
export function playbookChoiceInstruction(
  prompt: string,
  playbooks: readonly Pick<Playbook, 'id' | 'title' | 'description'>[],
): string {
  const list = playbooks.map((playbook) => `- ${playbook.id}: ${playbook.title}. ${playbook.description}`).join('\n');
  return [
    `The user gave the office this task:\n<task>\n${prompt}\n</task>`,
    `The office follows a playbook when one fits the work. These are its playbooks:\n${list}`,
    'Answer with the id of the playbook that fits the task best, or "none" when none of them fits it well. Answer with the id alone.',
  ].join('\n\n');
}

/** The playbook the answer names, of those it was asked about; none for any other answer. */
export function parsePlaybookChoice(answer: string, ids: readonly string[]): string | undefined {
  return answer
    .toLowerCase()
    .replace(/[`"'*.]/g, ' ')
    .split(/\s+/)
    .find((word) => ids.includes(word));
}

/** The middle value, or the mean of the two middle ones, rounded; none of nothing. */
function median(values: readonly number[]): number | undefined {
  if (values.length === 0) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]! : Math.round((sorted[middle - 1]! + sorted[middle]!) / 2);
}

/** How a playbook did on the tasks that followed it: how many, how many got to the end, and alone, and at what cost. */
export function playbookRecord(
  playbookId: string,
  tasks: readonly { readonly playbook?: TaskPlaybook; readonly tokens?: number }[],
): PlaybookRecord {
  const runs = tasks.filter((task) => task.playbook?.playbookId === playbookId);
  const done = runs.filter((task) => task.playbook!.state === 'done');
  const medianTokens = median(done.map((task) => task.tokens ?? 0));
  return {
    runs: runs.length,
    done: done.length,
    untouched: done.filter((task) => task.playbook!.touches === 0).length,
    ...(medianTokens === undefined ? {} : { medianTokens }),
  };
}
