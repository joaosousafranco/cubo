import type { CommandRefusal } from '@cubo/contract/kernel/CommandRefusal';
import {
  ALL_CHECKS,
  MAX_PLAYBOOK_STEPS,
  MAX_SEND_BACKS,
  PLAYBOOK_FLOORS,
  type PlaybookFloors,
  type PlaybookRecord,
  type PlaybookStep,
  type RefusedCheck,
  type TaskPlaybook,
} from '@cubo/contract/kernel/Playbooks';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { InvalidPlaybookFailure } from './InvalidPlaybookFailure';
import { LimitRefusedFailure } from './LimitRefusedFailure';
import { OfficeAddressRefusedFailure } from './OfficeAddressRefusedFailure';
import {
  DEFAULT_SEND_BACKS,
  MAX_HANDOVER,
  MAX_PLAYBOOK_DESCRIPTION,
  MAX_PLAYBOOK_GATE,
  MAX_PLAYBOOK_ID,
  MAX_PLAYBOOK_TEXT,
  MAX_PLAYBOOK_TITLE,
  type Playbook,
  type PlaybookManifest,
} from './Playbook';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SkillFiles } from './SkillFiles';

const PLAYBOOK_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

type Moved = { readonly at: string; readonly staffId?: string; readonly handover?: string };

type StepRecordInput = {
  readonly sentBack: number;
  readonly gate?: { readonly passed: boolean; readonly output: string };
  readonly byYou?: boolean;
};

/** Reads playbooks and runs their steps: who does each, its gates, and what people are told. */
@Injectable()
export class PlaybookRules {
  constructor(private readonly skillFiles: SkillFiles) {}

  private invalid<T>(message: string): Result<T, InvalidPlaybookFailure> {
    return Fail(new InvalidPlaybookFailure(message));
  }

  private isFloors(value: string): value is PlaybookFloors {
    return PLAYBOOK_FLOORS.some((floors) => floors === value);
  }

  /** Reads a step's section: its title from the heading, then `Who:` and `Gate:` lines, then its instructions. */
  private readStep(
    heading: string,
    lines: readonly string[],
    agentTypeIds: readonly string[],
  ): Result<PlaybookStep, InvalidPlaybookFailure> {
    const title = heading.replace(/^\d+[.)]\s*/, '').trim();
    if (!title || title.length > MAX_PLAYBOOK_TITLE)
      return this.invalid(`A step's title has 1 to ${MAX_PLAYBOOK_TITLE} characters.`);
    const fields = new Map<string, string>();
    let start = 0;
    for (const line of lines) {
      const field = /^(who|gate):\s*(.*)$/i.exec(line.trim());
      if (field) fields.set(field[1]!.toLowerCase(), field[2]!.trim());
      else if (line.trim()) break;
      start += 1;
    }
    const who = fields.get('who') ?? '';
    if (!who) return this.invalid(`Say who does "${title}": an agent type's id, or "you".`);
    if (who.toLowerCase() !== 'you' && !agentTypeIds.includes(who)) {
      return this.invalid(`"${title}" is for "${who}", which is not an agent type of the office.`);
    }
    const gate = fields.get('gate');
    if (gate !== undefined && (!gate || gate.length > MAX_PLAYBOOK_GATE)) {
      return this.invalid(
        `A gate names a check of the floor's rules in 1 to ${MAX_PLAYBOOK_GATE} characters, or "${ALL_CHECKS}".`,
      );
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
  parsePlaybook(
    text: string,
    agentTypeIds: readonly string[],
  ): Result<PlaybookManifest, InvalidPlaybookFailure> {
    const source = text.replace(/^﻿/, '').replace(/\r\n/g, '\n');
    if (source.length > MAX_PLAYBOOK_TEXT)
      return this.invalid(`A playbook has at most ${MAX_PLAYBOOK_TEXT} characters.`);
    const lines = source.split('\n');
    const end = lines.indexOf('---', 1);
    if (lines[0] !== '---' || end < 0) {
      return this.invalid(
        'A playbook starts with frontmatter between two "---" lines, with its name, title and description.',
      );
    }
    const fields = this.skillFiles.frontmatter(lines.slice(1, end));
    const id = fields.get('name') ?? '';
    if (!PLAYBOOK_ID.test(id) || id.length > MAX_PLAYBOOK_ID) {
      return this.invalid(
        `A playbook's name is its id: lower-case letters, digits and single hyphens, at most ${MAX_PLAYBOOK_ID}.`,
      );
    }
    const title = fields.get('title') || id;
    if (title.length > MAX_PLAYBOOK_TITLE)
      return this.invalid(`A playbook's title has at most ${MAX_PLAYBOOK_TITLE} characters.`);
    const description = fields.get('description') ?? '';
    if (!description || description.length > MAX_PLAYBOOK_DESCRIPTION) {
      return this.invalid(
        `A playbook needs a description of what it is for, at most ${MAX_PLAYBOOK_DESCRIPTION} characters.`,
      );
    }
    const floors = fields.get('floors') || 'any';
    if (!this.isFloors(floors))
      return this.invalid('Say the floors it is for as "any", "git" or "folder".');
    const sendBack = Number(fields.get('send-back') ?? DEFAULT_SEND_BACKS);
    if (!Number.isInteger(sendBack) || sendBack < 0 || sendBack > MAX_SEND_BACKS) {
      return this.invalid(`"send-back" is a whole number from 0 to ${MAX_SEND_BACKS}.`);
    }
    const sections: { heading: string; lines: string[] }[] = [];
    for (const line of lines.slice(end + 1)) {
      const heading = /^##\s+(.*)$/.exec(line);
      if (heading) sections.push({ heading: heading[1]!, lines: [] });
      else sections.at(-1)?.lines.push(line);
    }
    if (sections.length === 0 || sections.length > MAX_PLAYBOOK_STEPS) {
      return this.invalid(
        `A playbook has 1 to ${MAX_PLAYBOOK_STEPS} steps, each under a "## " heading.`,
      );
    }
    const steps: PlaybookStep[] = [];
    for (const section of sections) {
      const [step, failure] = this.readStep(section.heading, section.lines, agentTypeIds);
      if (failure) return Fail(failure);
      steps.push(step);
    }
    if (steps[0]!.who.kind === 'you')
      return this.invalid('The first step is for an agent type: someone has to start the work.');
    return Ok({ id, title, description, floors, sendBack, steps });
  }

  /** The agent type that starts a playbook's work. */
  firstType(playbook: Pick<Playbook, 'steps'>): string {
    const [first] = playbook.steps;
    return first?.who.kind === 'agentType' ? first.who.agentTypeId : '';
  }

  /** The agent type of the step under way; empty when the step is yours. */
  stepType(playbook: Pick<TaskPlaybook, 'steps' | 'step'>): string {
    return this.firstType({ steps: playbook.steps.slice(playbook.step) });
  }

  /** Whether a task's playbook still moves the work on: the review desk leaves such a task alone. */
  playbookUnderWay(task: { readonly playbook?: TaskPlaybook }): boolean {
    return task.playbook !== undefined && task.playbook.state !== 'done';
  }

  /** A task's playbook at its start: the first step under way. */
  startPlaybook(playbook: Pick<Playbook, 'id' | 'title' | 'steps' | 'sendBack'>): TaskPlaybook {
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

  private whoText(step: PlaybookStep) {
    return step.who.kind === 'you' ? 'you' : step.who.agentTypeId;
  }

  /** The words an agent reads for a refusal the playbook kept. */
  private refusalExplanation(refused: CommandRefusal): string {
    const failure =
      refused.kind === 'limit'
        ? new LimitRefusedFailure(refused.limit)
        : new OfficeAddressRefusedFailure();
    return failure.explanation;
  }

  private gateText(gate: string) {
    return gate === ALL_CHECKS ? 'every check of the floor’s rules' : `“${gate}”`;
  }

  /** What the person of the step under way reads: the playbook, their step, and what the person before handed over. */
  stepBrief(playbook: TaskPlaybook): string {
    const step = playbook.steps[playbook.step]!;
    const all = playbook.steps
      .map((each, index) => `${index + 1}. ${each.title} (${this.whoText(each)})`)
      .join(', ');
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
        ? `When your step is done, end your turn saying what you did: the office then checks ${this.gateText(step.gate)} and moves the work on, or sends it back to you. You need not run those checks first: run the tests that cover your step.`
        : 'When your step is done, end your turn saying what you did: the office then moves the work on.',
    );
    return lines.join('\n\n');
  }

  /** What goes back to the person when their step's gate did not pass. */
  sentBackMessage(playbook: TaskPlaybook, output: string): string {
    const step = playbook.steps[playbook.step]!;
    return `The gate of “${step.title}” did not pass, so the work comes back to you (${playbook.sentBack} of ${playbook.maxSendBacks}):\n${output}\n\nFix it, then end your turn again.`;
  }

  /** The step is done: it is recorded, and the next one is under way, or yours, or the playbook is done. */
  private moveOn(
    playbook: TaskPlaybook,
    record: Omit<StepRecordInput, 'sentBack'>,
    moved: Moved,
  ): TaskPlaybook {
    const { blockedBy: _blocked, refusedChecks: _refused, handover: _handover, ...rest } = playbook;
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

  /** The step's gate passed, or it had none. */
  gatePassed(
    playbook: TaskPlaybook,
    gate: { readonly passed: boolean; readonly output: string } | undefined,
    moved: Moved,
  ): TaskPlaybook {
    return this.moveOn(playbook, gate ? { gate } : {}, moved);
  }

  /** The step's gate failed: the work goes back to the person, or, once it went back as often as it may, comes to you. */
  gateFailed(
    playbook: TaskPlaybook,
    output: string,
    refusedChecks?: readonly RefusedCheck[],
  ): { readonly playbook: TaskPlaybook; readonly sendBack: boolean } {
    if (playbook.sentBack < playbook.maxSendBacks) {
      return { playbook: { ...playbook, sentBack: playbook.sentBack + 1 }, sendBack: true };
    }
    return { playbook: this.playbookStuck(playbook, output, refusedChecks), sendBack: false };
  }

  /**
   * The work cannot go on without you: a gate kept failing or was refused, or the step cannot be done as written. The
   * reason is what you read, so each refused check is kept beside it with why, for the console to word.
   */
  playbookStuck(
    playbook: TaskPlaybook,
    reason: string,
    refusedChecks?: readonly RefusedCheck[],
  ): TaskPlaybook {
    return {
      ...playbook,
      state: 'blocked',
      blockedBy: reason,
      ...(refusedChecks ? { refusedChecks } : {}),
      touches: playbook.touches + 1,
    };
  }

  /** What goes to the person when you send a step that kept failing back to them. */
  sentBackAgainMessage(
    playbook: TaskPlaybook,
    reason: string,
    refusedChecks: readonly RefusedCheck[] = [],
  ): string {
    const step = playbook.steps[playbook.step]!;
    const why = refusedChecks
      .map((each) => `\n“${each.check}”: ${this.refusalExplanation(each.why)}`)
      .join('');
    return `You sent “${step.title}” back, with ${playbook.maxSendBacks} more tries at its gate. It stopped at:\n${reason}${why}\n\nFix it, then end your turn again.`;
  }

  /** You moved the work on: your step is done, or you let a step whose gate kept failing go on. */
  movedOnByYou(playbook: TaskPlaybook, moved: Moved): TaskPlaybook {
    return this.moveOn(playbook, { byYou: true }, moved);
  }

  /** You sent a step whose gate kept failing back to its person, who has the same tries again. */
  sentBackByYou(playbook: TaskPlaybook): TaskPlaybook {
    const { blockedBy: _blocked, refusedChecks: _refused, ...rest } = playbook;
    return { ...rest, sentBack: 0, state: 'running' };
  }

  /** Whether a playbook is for a floor: any floor, a git repository, or a plain folder. */
  fitsFloor(playbook: Pick<Playbook, 'floors'>, floor: { readonly git?: unknown }): boolean {
    if (playbook.floors === 'any') return true;
    return (playbook.floors === 'git') === (floor.git !== undefined);
  }

  /** The office's question when it chooses a new task's playbook: which of these fits, if any. */
  playbookChoiceInstruction(
    prompt: string,
    playbooks: readonly Pick<Playbook, 'id' | 'title' | 'description'>[],
  ): string {
    const list = playbooks
      .map((playbook) => `- ${playbook.id}: ${playbook.title}. ${playbook.description}`)
      .join('\n');
    return [
      `The user gave the office this task:\n<task>\n${prompt}\n</task>`,
      `The office follows a playbook when one fits the work. These are its playbooks:\n${list}`,
      'Answer with the id of the playbook that fits the task best, or "none" when none of them fits it well. Answer with the id alone.',
    ].join('\n\n');
  }

  /** The playbook the answer names, of those it was asked about; none for any other answer. */
  parsePlaybookChoice(answer: string, ids: readonly string[]): string | undefined {
    return answer
      .toLowerCase()
      .replace(/[`"'*.]/g, ' ')
      .split(/\s+/)
      .find((word) => ids.includes(word));
  }

  /** The middle value, or the mean of the two middle ones, rounded; none of nothing. */
  private median(values: readonly number[]): number | undefined {
    if (values.length === 0) return undefined;
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 1
      ? sorted[middle]!
      : Math.round((sorted[middle - 1]! + sorted[middle]!) / 2);
  }

  /** How a playbook did on the tasks that followed it: how many, how many got to the end, and alone, and at what cost. */
  playbookRecord(
    playbookId: string,
    tasks: readonly { readonly playbook?: TaskPlaybook; readonly tokens?: number }[],
  ): PlaybookRecord {
    const runs = tasks.filter((task) => task.playbook?.playbookId === playbookId);
    const done = runs.filter((task) => task.playbook!.state === 'done');
    const medianTokens = this.median(done.map((task) => task.tokens ?? 0));
    return {
      runs: runs.length,
      done: done.length,
      untouched: done.filter((task) => task.playbook!.touches === 0).length,
      ...(medianTokens === undefined ? {} : { medianTokens }),
    };
  }
}
