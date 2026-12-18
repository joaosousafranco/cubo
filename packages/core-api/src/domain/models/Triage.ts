import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import type { AgentType } from './AgentType';
import { OracleFailure } from './OracleFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OracleText } from './OracleText';

/** The most leads one request is split into. */
export const MAX_LEADS = 4;

export type TaskLead = {
  readonly agentTypeId: string;
  readonly name: string;
  readonly prompt: string;
};

/** What the office read from a task given without a person or agent type. */
export type TaskTriage = {
  readonly agentTypeId: string;
  readonly name: string;
  /** For a request that is several separate tasks, what one of them covers ("assigned work item, with its own pull request"). */
  readonly each?: string;
  /** Two or more unrelated pieces of work, a lead each, the main one first. */
  readonly leads?: readonly TaskLead[];
};

type Typed = Pick<AgentType, 'id' | 'title' | 'description'>;

/** Words in a type's id or title that name who plans work from the business side, the best lead first. */
const PLANNER_WORDS: readonly (readonly string[])[] = [
  ['product owner', 'product-owner', 'dono do produto'],
  ['business analyst', 'business-analyst', 'analista de neg'],
  ['analyst', 'analista'],
  ['requirement', 'requisito'],
];
export type TriageOptions = {
  /** Specialists share the work out (the office's teamwork is not "alone"): build work goes to the planner to lead. */
  readonly shared: boolean;
};
const LINE_EDGES = '*`- ';
const VALUE_EDGES = '*`" ';
const ONE_TASK = new Set(['no', 'none', 'one', 'single', 'não', 'nao']);

/** Asks the office which agent type leads a task, reads its answer, and writes the lead's prompt. */
@Injectable()
export class Triage {
  constructor(private readonly oracleText: OracleText) {}

  private plannerScore(type: Typed): number {
    const text = `${type.id} ${type.title}`.toLowerCase();
    return PLANNER_WORDS.findIndex((words) => words.some((word) => text.includes(word))) + 1;
  }

  /**
   * The type that leads work to build or change something when specialists share it out: the one who plans it from the
   * business side and settles its requirements first (a product owner, else a business analyst); none when no type does.
   */
  plannerOf(types: readonly Typed[]): Typed | undefined {
    const scored = types.filter((type) => this.plannerScore(type) > 0);
    return [...scored].sort(
      (a, b) => this.plannerScore(a) - this.plannerScore(b) || a.id.localeCompare(b.id),
    )[0];
  }

  triageInstruction(prompt: string, types: readonly Typed[], { shared }: TriageOptions): string {
    const sorted = [...types].sort((a, b) =>
      this.oracleText.typeName(a) < this.oracleText.typeName(b) ? -1 : 1,
    );
    const list = sorted.map((t) => `- ${this.oracleText.typeName(t)}: ${t.description}`).join('\n');
    const planner = shared ? this.plannerOf(types) : undefined;
    const analyst = planner
      ? 'A task that asks to build, create, change, fix or improve something (an app, a game, a site, a feature, a bug, a ' +
        `work item to deliver) goes to ${this.oracleText.typeName(planner)}, who settles its requirements first and leads the specialists ` +
        '(software engineer, QA, code reviewer and the others) through it, even when most of the work is code; only work that is ' +
        'another type’s alone (reviewing a given pull request, testing only, a question, a job a type was made for) goes ' +
        'to that type. '
      : '';
    return (
      `An office has these agent types:\n${list}\n\n` +
      'Which one should do the task below, and what is its short name? Pick the type whose work it is; for a mix, the type ' +
      'who does the main part. ' +
      analyst +
      'The name is 2 to 5 words, like the title of a card on a work board, in the task’s language. ' +
      'Also decide whether it is one task or several separate ones. Several when the request asks for the same work done ' +
      'separately for each of several items, each ending on its own: "implement every work item assigned to me and open a ' +
      'pull request for each", "a report per repository". One when it asks for one result, even about many items: ' +
      '"implement all my work items in one pull request", "list my open work items", or when it names one item. ' +
      'Last, decide how many leads it needs. One lead in almost every case: the lead plans the work and gives parts to ' +
      'colleagues itself, so a feature with its tests and its review, or steps that depend on each other, are one lead. ' +
      `Several leads (at most ${MAX_LEADS}) only when the request holds two or more pieces of work that are ` +
      'unrelated, each with a result of its own, that different people can do at the same time: "fix the login timeout ' +
      'and write the release notes for 2.3". ' +
      'Reply with these three lines and nothing else:\ntype: <one agent type name from the list>\nname: <the short name>\n' +
      'split: no, or for several separate tasks what one of them covers, e.g. "assigned work item, with its own pull request"\n' +
      'and, only for several leads, one more line for each piece, the main one first:\n' +
      'lead: <agent type name> | <the piece’s short name> | <the piece’s task in one line, standing on its own>\n' +
      `Do not do the task.\n\nThe task:\n${this.oracleText.clip(prompt)}`
    );
  }

  /** Reads "type: …", "name: …", "split: …" and the "lead: …" lines; the type must be one of the office's. */
  parseTriage(answer: string, types: readonly Typed[]): Result<TaskTriage, OracleFailure> {
    const lines = answer
      .split('\n')
      .map((line) => this.oracleText.trimChars(line.trim(), LINE_EDGES));
    const field = (key: string) => {
      const line = lines.find((l) => l.toLowerCase().startsWith(`${key}:`));
      return line === undefined
        ? undefined
        : this.oracleText.trimChars(line.slice(key.length + 1).trim(), VALUE_EDGES);
    };
    const typeText = field('type');
    const type = this.oracleText.findTypeNamed(types, typeText);
    if (!type) {
      return Fail(
        new OracleFailure(
          typeText === undefined
            ? 'the model named no agent type'
            : `the model named "${typeText}", which is not an agent type here`,
        ),
      );
    }
    const each = this.eachOf(field('split'));
    const leads = this.leadsIn(lines, types);
    return Ok({
      agentTypeId: type.id,
      name: this.nameOnly(field('name')),
      ...(each ? { each } : {}),
      ...(leads.length > 1 ? { leads } : {}),
    });
  }

  private leadsIn(lines: readonly string[], types: readonly Typed[]): TaskLead[] {
    const leads: TaskLead[] = [];
    for (const line of lines.filter((l) => l.toLowerCase().startsWith('lead:'))) {
      const parts = this.splitLimit(line.slice('lead:'.length), '|', 3).map((p) =>
        this.oracleText.trimChars(p.trim(), VALUE_EDGES),
      );
      const type = this.oracleText.findTypeNamed(types, parts[0]);
      if (parts.length === 3 && parts[2] && type && leads.length < MAX_LEADS) {
        leads.push({ agentTypeId: type.id, name: this.nameOnly(parts[1]), prompt: parts[2] });
      }
    }
    return leads;
  }

  private splitLimit(text: string, separator: string, limit: number): string[] {
    const parts = text.split(separator);
    return parts.length <= limit
      ? parts
      : [...parts.slice(0, limit - 1), parts.slice(limit - 1).join(separator)];
  }

  private eachOf(split: string | undefined): string | undefined {
    const text = this.oracleText.trimChars(this.nameOnly(split), '. ');
    return text.length === 0 || ONE_TASK.has(text.toLowerCase()) ? undefined : text;
  }

  /** The name alone: an answer the model gave twice runs the second copy on after the name ("Kanban fixestype: developer"). */
  private nameOnly(name: string | undefined): string {
    if (!name?.trim()) return '';
    const lower = name.toLowerCase();
    const cuts = ['type:', 'name:', 'split:']
      .map((key) => lower.indexOf(key))
      .filter((index) => index > 0);
    const cut = cuts.length > 0 ? Math.min(...cuts) : name.length;
    return this.oracleText.trimChars(name.slice(0, cut).trim(), VALUE_EDGES);
  }

  /** The prompt of one of several leads' tasks: its piece, who has the others, and the user's request as written. */
  leadPrompt(request: string, lead: TaskLead, leads: readonly TaskLead[]): string {
    const others = leads.filter((l) => l !== lead).map((l) => `"${l.name}"`);
    return (
      `${lead.prompt.trimEnd()}\n\n` +
      `The office read the user’s request as ${leads.length} unrelated pieces of work and gave each its own task and lead. This ` +
      `task is "${lead.name}"; ${others.join(', ')} ${others.length === 1 ? 'is' : 'are'} other people’s: do none of it. ` +
      'Report to the user when you finish.\n\n' +
      `The user’s request:\n${request.trim()}`
    );
  }
}
