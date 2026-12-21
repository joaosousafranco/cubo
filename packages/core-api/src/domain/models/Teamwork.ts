import type { TeamworkMode } from '@cubo/contract/kernel/Teamwork';
import type { MessageOrigin } from '@cubo/contract/kernel/Transcript';
import { Injectable } from '@nestjs/common';

import type { AgentType } from './AgentType';

/** `to` for someone of the type who is free, else the least busy of them. */
export const TO_ANYONE = 'anyone';

/** `to` for a new hire of the type. */
export const TO_NEW_HIRE = 'new';
const BRIEF_FROM = '\n\nA sub-task from ';
const REPORTS = /^(.+?) (?:finished|ended) the sub-task "/;

/** How the office's own messages open (its word to carry on after a restart, and the nudge to share a task out that
 * earlier offices sent, still in their transcripts), so the conversation shows them as the office's, not the user's. */
/** Told to a task whose turn stalled: its agent went silent mid-way, so the office ended the turn and started another. */
export const STALLED_TURN =
  'Nothing came from you for 10 minutes, so the office ended your turn. Carry on with the task from where you left ' +
  'off: look at what is already done before you redo any of it.';
const OFFICE_OPENINGS = [
  'You did this turn alone and gave nothing out',
  'You were interrupted. Carry on',
  'Nothing came from you for 10 minutes',
];
/** Told to a task restarted while its sub-tasks carry on. */
export const CARRY_ON_LEAD =
  'You were interrupted. Carry on with the task from where you left off. Your colleagues carry on with their sub-tasks too: ' +
  'their reports come back to you as messages.';
const TO_RULE =
  `- \`to\` is your staffing decision: "${TO_ANYONE}" (someone of the type who is free, else the least busy), a ` +
  `colleague's name, or "${TO_NEW_HIRE}" (the office hires someone of the type). Unsure who works here → call ` +
  'colleagues_list first.';

const CANNOT_RULE =
  '- Part of the task is work your agent type does not or cannot do → give that part to the colleague type that does it, as ' +
  'a sub-task, with the colleagues_delegate tool. Never stop at saying you cannot.';

const DELEGATED_RULE =
  '- Only colleagues_delegate gives work out. Never say work was delegated unless it answered "Delegated".';

/** Hand-offs cost time: what a lead weighs before sharing a task out. */
const SIZE_RULE =
  '- Size the task first. One person can build it in one sitting and the request is clear → do it yourself, start to ' +
  'finish: a question, a look, a fix, a small feature, or a new self-contained piece such as a script, a page or a ' +
  'single-file app. Every hand-off costs time: a sub-task starts from nothing, and its report has you read the whole ' +
  'task again.';

const DISMISS_RULE =
  '- A colleague whose part reported stays on your task, at their desk, until it closes. No longer need them → ' +
  'colleagues_dismiss with their name lets them go: they leave the office.';

const SPLIT_RULE =
  "- Your task says the office split the user's request into separate tasks → start each with colleagues_start_task, " +
  'never with colleagues_delegate. Each gets its own folder and branch.';
/** Words that name a requirements specialist, the most specialised first. */
const REQUIREMENTS_WORDS: readonly (readonly string[])[] = [
  ['business analyst', 'business-analyst', 'analista de neg'],
  ['requirement', 'requisito'],
  ['product owner', 'product-owner', 'acceptance criteria', 'critérios de aceitação'],
];
/** What a sub-task's person is told: it is part of someone else's task, and cannot give work out in turn. */
export const SUB_TASK_SECTION = [
  '## A sub-task',
  "This task is part of a colleague's task. Do your part in their folder. You cannot delegate or start tasks: say in your " +
    'reply what is left and who could do it. Your last reply goes back to the colleague who gave you this work.',
].join('\n');

/** How a delegation went, for the agent that asked. */
export type DelegationReceipt = {
  readonly outcome: 'assigned' | 'hired' | 'queued';
  readonly staffName?: string;
  readonly typeTitle: string;
  readonly department?: string;
};

/** What the people of a task and its sub-tasks tell each other. */
@Injectable()
export class Teamwork {
  /** The person and their agent type, as a colleague names them: "Rui (Developer)", or "a Developer" for nobody yet. */
  who(name: string | undefined, typeTitle: string): string {
    return name ? `${name} (${typeTitle})` : `a ${typeTitle}`;
  }

  /**
   * The sub-task's prompt: the brief, the scenarios its person owns (a block that starts on its own lines), who gave it,
   * and that the last reply goes back to them.
   */
  subTaskPrompt(brief: string, by: string, parentTitle: string, scenarios = ''): string {
    return (
      `${brief.trim()}${scenarios}${BRIEF_FROM}${by}, part of the task "${parentTitle}". When you finish, your last reply goes back to ` +
      'them: say what you did, what you found and anything left undone.'
    );
  }

  /** What the task's person gets when a sub-task ends: who did it and their last reply. */
  reportMessage(by: string, title: string, reply: string | undefined): string {
    const text = reply?.trim();
    return text
      ? `${by} finished the sub-task "${title}" and reports:\n\n${text}`
      : `${by} ended the sub-task "${title}" without a reply.`;
  }

  /** Whether a message to an agent is a colleague's brief or report (and whose) or the office's nudge, to show it as such. */
  originOf(text: string): MessageOrigin | undefined {
    if (OFFICE_OPENINGS.some((opening) => text.startsWith(opening))) return { kind: 'office' };
    const report = REPORTS.exec(text);
    if (report) return { kind: 'report', name: report[1]! };
    const at = text.lastIndexOf(BRIEF_FROM);
    if (at < 0) return undefined;
    const by = text.slice(at + BRIEF_FROM.length).split(', part of the task "', 1)[0]!;
    return { kind: 'brief', name: by };
  }

  /** What a task started by another task adds to its prompt. */
  startedPrompt(prompt: string, by: string, fromTitle: string): string {
    return (
      `${prompt.trim()}\n\nStarted by ${by} from the task "${fromTitle}", which split the user's request into separate ` +
      "tasks. This task is the user's own: report to the user when you finish."
    );
  }

  /** The user's request, and what the office asks of the person who splits it into separate tasks. */
  coordinatorPrompt(request: string, each: string): string {
    const item = each.trim().replace(/\.+$/, '');
    return (
      `${request.trim()}\n\n` +
      `The office read this request as several separate tasks, one for each ${item}. Start them; do not do them:\n` +
      '1. Find every item the request means.\n' +
      '2. Start one task for each with the colleagues_start_task tool: a one-line title, then the task. Make each task stand on ' +
      'its own: the item (its id and link), what to do, and what done looks like as the user asked it (for example its own ' +
      'pull request). The office picks who takes each one and gives each its own folder and branch.\n' +
      "3. Do none of the items' work yourself. Reply with the tasks you started, one line each, and any item you left out " +
      'and why.\n' +
      'Only one item → start nothing, and do the work yourself.'
    );
  }

  /** A type's description without a leading "Title:", which some types repeat. */
  private withoutTitle(type: AgentType): string {
    const prefix = `${type.title}:`;
    return type.description.toLowerCase().startsWith(prefix.toLowerCase())
      ? type.description.slice(prefix.length).trim()
      : type.description.trim();
  }

  /**
   * The teamwork rules for a lead's instructions: who the colleagues are and how to give them work, as the office's teamwork
   * setting allows. Working alone, the lead hears only that nothing goes out.
   */
  colleaguesSection(
    own: AgentType,
    types: readonly AgentType[],
    mode: TeamworkMode = 'share',
  ): string | undefined {
    const others = types
      .filter((type) => type.id !== own.id && !type.temporary && !type.hidden)
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((type) => `- ${type.id} (${type.title}): ${this.withoutTitle(type)}`.trimEnd());
    if (others.length === 0) return undefined;
    if (mode === 'alone') {
      return [
        '## Working alone',
        'The office has you work alone: do every part of your task yourself, checks included. Nothing goes to colleagues, ' +
          'and colleagues_delegate refuses. Part of the task is work you may not do → do what you can, and say in your ' +
          'reply what is left and which agent type could do it.',
        SPLIT_RULE,
      ].join('\n');
    }
    if (mode === 'lean') {
      return [
        '## Your colleagues',
        'The task you were given is yours: do it yourself as far as your agent type can. The office keeps hand-offs few, ' +
          'because every report has you read the whole task again. Colleagues of other agent types work next to you:',
        others.join('\n'),
        CANNOT_RULE,
        '- Never give out a check of your own result, or a part you could do yourself, to go faster.',
        '- Give out all you need at once. A sub-task works in your folder; the reports come back together, in one message, ' +
          'once every sub-task has ended. End your turn saying who is doing what, then check the reports, carry on, and ' +
          'tell the user the outcome.',
        TO_RULE,
        DELEGATED_RULE,
        DISMISS_RULE,
        SPLIT_RULE,
      ].join('\n');
    }
    return [
      '## Your colleagues',
      'You lead this task. Colleagues of other agent types work next to you:',
      others.join('\n'),
      SIZE_RULE,
      '- Share it out when it is large, unclear or risky: parts that can go in parallel, a change across much of the ' +
        'existing code, or work your agent type does not do.',
      this.requirementsRule(own, types),
      '- Give each part to the agent type most specialised for it, as a sub-task. Keep for yourself what your own agent ' +
        'type is the specialist for.',
      '- A large or risky change to existing code gets a review and tests from those colleague types before you report. ' +
        'A small or self-contained one you check yourself: run it, and its tests when it has them.',
      TO_RULE,
      '- A sub-task works in your folder. Its report comes back to you as a message: check it, carry on, and tell the user the ' +
        'outcome. Give independent parts to several colleagues at once.',
      DELEGATED_RULE,
      DISMISS_RULE,
      SPLIT_RULE,
    ].join('\n');
  }

  /** How specialised a type is in writing requirements, by its id, title and description: 0 when it is not. */
  private requirementsScore(type: AgentType): number {
    const text = `${type.id} ${type.title} ${type.description}`.toLowerCase();
    return REQUIREMENTS_WORDS.findIndex((words) => words.some((word) => text.includes(word))) + 1;
  }

  /** The agent type most specialised in a task's requirements, among a floor's types; none when no type writes them. */
  requirementsType(types: readonly AgentType[]): AgentType | undefined {
    const scored = types.filter(
      (type) => !type.temporary && !type.hidden && this.requirementsScore(type) > 0,
    );
    return [...scored].sort(
      (a, b) => this.requirementsScore(a) - this.requirementsScore(b) || a.id.localeCompare(b.id),
    )[0];
  }

  /** The first step of a large or unclear shared task: its requirements, from the type most specialised in them. */
  private requirementsRule(own: AgentType, types: readonly AgentType[]): string {
    const what =
      'the goal, who it is for, acceptance criteria that can be tested, what is out of scope and the open questions';
    const type = this.requirementsType(types);
    if (type && type.id !== own.id) {
      return (
        `- A large or unclear request → start with the requirements: before any other part, give ${type.id} ` +
        `(${type.title}) a sub-task to write them ` +
        `(${what}), and build every other part on their report.`
      );
    }
    return `- A large or unclear request → start with the requirements: write them yourself first (${what}), then give the parts out.`;
  }

  /** How a delegation went, in words; `together` when the reports come back in one message once every sub-task ended. */
  describeDelegation(receipt: DelegationReceipt, together = false): string {
    const person = this.who(receipt.staffName, receipt.typeTitle);
    const where = receipt.department ? ` in ${receipt.department}` : '';
    const what =
      receipt.outcome === 'hired'
        ? `Delegated: the office hired ${person}${where}, who has started on the sub-task.`
        : receipt.outcome === 'queued'
          ? `Delegated: the sub-task waits in the queue for ${person}${where}, until the office has room.`
          : `Delegated: ${person}${where} has started on the sub-task.`;
    if (together) {
      return (
        `${what} It works in your folder. The reports of all your sub-tasks come back to you together, in one message, ` +
        'once every one has ended. The task is still yours: carry on with your part, give out anything else you need now, ' +
        'then end your turn saying who is doing what.'
      );
    }
    return (
      `${what} It works in your folder, and their report comes back to you as a message when they finish. The task is still ` +
      'yours: carry on with your part, or end your turn saying who is doing what, and pick up again when the report comes.'
    );
  }

  /** How a separate task started, for the agent that started it. */
  /** What the lead hears after dismissing a colleague from their task. */
  describeDismissal(name: string, left: boolean): string {
    const base = `Dismissed ${name}: they no longer work on this task`;
    return left
      ? `${base} and left the office; their unfinished part was dropped.`
      : `${base}; their unfinished part was dropped. They stay in the office because they still work on another task.`;
  }

  describeStarted(title: string, outcome: DelegationReceipt['outcome'], person: string): string {
    const how =
      outcome === 'hired'
        ? `the office hired ${person}, who has started on it`
        : outcome === 'queued'
          ? `it waits in the office's queue for ${person}`
          : `${person} has started on it`;
    return `Started "${title}": ${how}. It is the user's own task, in its own folder: its person reports to the user, not to you.`;
  }
}
