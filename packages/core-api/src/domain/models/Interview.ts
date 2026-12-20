// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AUTONOMY_PRESETS, Autonomy, type AutonomyPreset } from '@cubo/contract/kernel/Autonomy';
import {
  type InterviewAnswer,
  type InterviewReading,
  LOOP_MINUTES,
  MAX_STARTER_HIRES,
  MAX_STARTER_NOTES,
  MAX_STARTER_REQUIREMENTS,
  type StarterHire,
  type StarterLoop,
  type StarterNote,
  type StarterRequirement,
  type StarterTask,
  type StarterTeam,
} from '@cubo/contract/kernel/Interview';
import { ENTRY_TEXT_MAX, NOTEBOOK_KINDS } from '@cubo/contract/kernel/Notebook';
import type { RunMode } from '@cubo/contract/kernel/RunMode';
import {
  CAPABILITY_NAME_MAX,
  REQUIREMENT_STATEMENT_MAX,
  REQUIREMENT_TITLE_MAX,
  SCENARIO_PART_MAX,
} from '@cubo/contract/kernel/Spec';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import type { AgentType } from './AgentType';
import { OracleFailure } from './OracleFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OracleText } from './OracleText';
import type { CapabilityDraft } from './SpecCapability';

/** The most files the office looks through in a new floor's folder. */
export const SURVEY_FILES = 2000;

/** The most files the office reads through, and how much of each. */
export const MAX_READ_FILES = 6;
export const READ_CHARS = 3000;

/** The most questions the interview asks. */
export const MAX_QUESTIONS = 3;

/** The longest department name a proposal gets, as a floor allows it. */
const DEPARTMENT_CHARS = 40;

/** The longest name a first task gets. */
const TASK_TITLE_CHARS = 60;

const LINE_EDGES = '"*`- ';

/** A spec line's parts: capability, title, statement, when and then. */
const SPEC_LINE_PARTS = 5;

/** Files that say what a project is and how it is built, best first; each matches a file at the folder's top. */
const KEY_FILES: readonly RegExp[] = [
  /^readme(\.[a-z]+)?$/i,
  /^agents\.md$/i,
  /^contributing(\.[a-z]+)?$/i,
  /^(package\.json|pyproject\.toml|cargo\.toml|go\.mod|pom\.xml|build\.gradle(\.kts)?|composer\.json|gemfile|requirements\.txt|makefile|.+\.csproj|.+\.sln)$/i,
];

const DOCS = /^docs?\/[^/]+\.(md|txt|rst)$/i;
const TOP_TEXT = /^[^/]+\.(md|txt|rst)$/i;
const PRESET_HINTS: Readonly<Record<AutonomyPreset, string>> = {
  careful: 'people read freely and ask before they edit, run commands or reach the network',
  balanced: 'people edit and run commands, and ask before they commit, publish or delete',
  autopilot: 'people go ahead with everything and tell the user afterwards',
};
type Typed = Pick<AgentType, 'id' | 'title' | 'description'>;

/** A playbook the first task may follow: its id, name and what it is for. */
export type Playbooked = {
  readonly id: string;
  readonly title: string;
  readonly description: string;
};

/** The floor interview: what it reads of the folder, what it asks, and the proposal it reads back. */
@Injectable()
export class Interview {
  constructor(
    private readonly oracleText: OracleText,
    private readonly autonomy: Autonomy,
  ) {}

  /** What a folder holds, in a few lines: how many files, what is at its top and the kinds of files most common in it. */
  surveyOf(paths: readonly string[], truncated: boolean): string {
    if (paths.length === 0) return 'The folder is empty.';
    const top = [
      ...new Set(paths.map((path) => (path.includes('/') ? `${path.split('/')[0]}/` : path))),
    ].slice(0, 20);
    const kinds = new Map<string, number>();
    for (const path of paths) {
      const name = path.split('/').at(-1)!;
      const dot = name.lastIndexOf('.');
      const kind = dot > 0 ? name.slice(dot).toLowerCase() : name;
      kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
    }
    const common = [...kinds]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 8)
      .map(([kind, count]) => `${kind} (${count})`);
    return [
      truncated
        ? `The folder holds more than ${paths.length} files.`
        : `The folder holds ${paths.length} files.`,
      `At its top: ${top.join(', ')}.`,
      `The most common files: ${common.join(', ')}.`,
    ].join('\n');
  }

  /** The files worth reading first: what the project says about itself, how it is built, then its documents. */
  filesToRead(paths: readonly string[]): string[] {
    const ranked = KEY_FILES.flatMap((pattern) => paths.filter((path) => pattern.test(path)));
    const docs = paths.filter((path) => DOCS.test(path) || TOP_TEXT.test(path));
    return [...new Set([...ranked, ...docs])].slice(0, MAX_READ_FILES);
  }

  /** The question that has the office say what it found in a new floor's folder and what it asks the user. */
  readingInstruction(input: {
    readonly floorName: string;
    readonly survey: string;
    readonly files: readonly { readonly path: string; readonly text: string }[];
  }): string {
    const files =
      input.files.length > 0
        ? [
            'Files from the folder:',
            ...input.files.map(
              (file) => `=== ${file.path} ===\n${this.oracleText.clip(file.text, READ_CHARS)}`,
            ),
          ]
        : ['There is nothing in the folder to read.'];
    return [
      `A new floor of an office of coding agents works in the folder "${input.floorName}". Before anyone is hired, you ` +
        'read what is there and tell the user what you found.',
      input.survey,
      ...files,
      'Reply with these lines and nothing else:',
      'found: <what the folder is, its languages and tools, how it is built and tested, and what looks unfinished, in ' +
        'two to four plain sentences; for an empty folder, say so>',
      `question: <a short question for the user whose answer changes who should work here or how> (two or ${MAX_QUESTIONS} lines)`,
      'Write in the language of the folder’s documents.',
    ].join('\n');
  }

  /** What the office found and asks, read from its model's lines; it must have said what it found. */
  parseReading(answer: string, read: readonly string[]): Result<InterviewReading, OracleFailure> {
    let found = '';
    const questions: string[] = [];
    for (const raw of answer.split('\n')) {
      const line = this.oracleText.trimChars(raw.trim(), '*`- ');
      const lower = line.toLowerCase();
      if (lower.startsWith('found:'))
        found = this.oracleText.trimChars(line.slice('found:'.length).trim(), LINE_EDGES);
      else if (lower.startsWith('question:')) {
        const question = this.oracleText.trimChars(
          line.slice('question:'.length).trim(),
          LINE_EDGES,
        );
        if (question && questions.length < MAX_QUESTIONS) questions.push(question);
      }
    }
    return found
      ? Ok({ found, read, questions })
      : Fail(new OracleFailure('the model did not say what it found'));
  }

  /**
   * The preset the interview proposes for a new floor: the office's run mode, but never below balanced, so a floor set
   * up from the interview can edit files and run commands without asking first.
   */
  interviewPresetOf(runMode: RunMode): AutonomyPreset {
    const preset = this.autonomy.presetOfRunMode(runMode);
    return preset === 'careful' ? 'balanced' : preset;
  }

  /** The question that has the office propose a starter team for a new floor, from what it found and the user said. */
  proposalInstruction(input: {
    readonly floorName: string;
    readonly found: string;
    readonly answers: readonly InterviewAnswer[];
    readonly types: readonly Typed[];
    readonly playbooks?: readonly Playbooked[];
    /** How freely the office works unless a floor says otherwise. */
    readonly officePreset?: AutonomyPreset;
  }): string {
    const playbooks = input.playbooks ?? [];
    const officePreset = input.officePreset ?? 'balanced';
    const answered = input.answers.filter((each) => each.answer.trim());
    const answers =
      answered.length > 0
        ? [
            'The user answered:',
            ...answered.map(
              (each) => `- ${each.question} → ${this.oracleText.clip(each.answer, 500)}`,
            ),
          ]
        : ['The user answered none of the questions.'];
    const types = [...input.types].sort((a, b) =>
      this.oracleText.typeName(a).localeCompare(this.oracleText.typeName(b)),
    );
    return [
      `A new floor of an office of coding agents works in the folder "${input.floorName}". What the office found there:`,
      this.oracleText.clip(input.found),
      ...answers,
      'The office’s agent types:',
      ...types.map((type) => `- ${this.oracleText.typeName(type)}: ${type.description}`),
      'How freely the floor works:',
      ...AUTONOMY_PRESETS.map((preset) => `- ${preset}: ${PRESET_HINTS[preset]}`),
      `The office runs on ${officePreset} unless a floor says otherwise; propose ${officePreset} unless the user’s ` +
        'answers ask for another.',
      `Propose a starter team: 1 to ${MAX_STARTER_HIRES} people, the fewest that cover the work, each in a department ` +
        'named for what it does; how freely they work; a loop only when some work comes back again and again (checking ' +
        'new issues, a nightly report); the first task worth doing; what a new person here should know; and a first ' +
        'draft of what the product does, as the folder says it.',
      'Reply with these lines and nothing else:',
      'hire: <agent type name from the list> | <department name> | <why, in one line> (one line per person)',
      'autonomy: <careful, balanced or autopilot> | <why, in one line>',
      'loop: <minutes between rounds> | <the instruction for each round> | <why, in one line> (leave this line out ' +
        'when no work comes back)',
      'task: <the first task’s short name> | <the first task, standing on its own> | <why it comes first>',
      'note: <convention, gotcha, decision or link> | <what a new person on this floor should know, as the folder says ' +
        `it, in one line> (up to ${MAX_STARTER_NOTES} lines; leave them out when the folder says nothing worth keeping)`,
      'spec: <capability name> | <requirement title> | <what it must do, in one sentence> | <when this happens> | ' +
        `<then this is true> (up to ${MAX_STARTER_REQUIREMENTS} lines; requirements of one capability share its ` +
        'name; leave them out when the folder does not say what the product does)',
      ...(playbooks.length > 0
        ? [
            'playbook: <playbook name from the list below> | <why the first task follows it> (leave this line out when ' +
              'none fits the first task)',
            'The office’s playbooks, each a way of working through a task step by step:',
            ...playbooks.map((playbook) => `- ${playbook.title}: ${playbook.description}`),
          ]
        : []),
      'Write in the language of what the office found.',
    ].join('\n');
  }

  private fields(line: string, key: string) {
    return line
      .slice(key.length)
      .split('|')
      .map((field) => this.oracleText.trimChars(field.trim(), LINE_EDGES));
  }

  /** The playbook a line names, by its name or id, ignoring case. */
  private findPlaybookNamed(
    playbooks: readonly Playbooked[],
    name: string,
  ): Playbooked | undefined {
    const wanted = name.toLowerCase();
    return playbooks.find(
      (playbook) => playbook.title.toLowerCase() === wanted || playbook.id.toLowerCase() === wanted,
    );
  }

  /**
   * The starter team read from its model's lines; what names no known type or playbook, or misses its parts, is left out.
   * The playbook goes with the first task.
   */
  parseProposal(
    answer: string,
    types: readonly Typed[],
    playbooks: readonly Playbooked[] = [],
    officePreset: AutonomyPreset = 'balanced',
  ): Result<StarterTeam, OracleFailure> {
    const hires: StarterHire[] = [];
    let autonomy: StarterTeam['autonomy'] = { preset: officePreset, reason: '' };
    let loop: StarterLoop | undefined;
    let firstTask: StarterTask | undefined;
    const notes: StarterNote[] = [];
    const spec: StarterRequirement[] = [];
    let playbook: Playbooked | undefined;
    for (const raw of answer.split('\n')) {
      const line = this.oracleText.trimChars(raw.trim(), '*`- ');
      const lower = line.toLowerCase();
      if (lower.startsWith('hire:') && hires.length < MAX_STARTER_HIRES) {
        const [name, department = '', reason = ''] = this.fields(line, 'hire:');
        const type = this.oracleText.findTypeNamed(types, name);
        if (type) {
          hires.push({
            agentTypeId: type.id,
            department: department.slice(0, DEPARTMENT_CHARS) || type.title,
            reason,
          });
        }
      } else if (lower.startsWith('autonomy:')) {
        const [preset = '', reason = ''] = this.fields(line, 'autonomy:');
        const known = AUTONOMY_PRESETS.find((each) => each === preset.toLowerCase());
        if (known) autonomy = { preset: known, reason };
      } else if (lower.startsWith('loop:') && !loop) {
        const [minutes = '', instruction = '', reason = ''] = this.fields(line, 'loop:');
        const every = Number.parseInt(minutes, 10);
        if (instruction && every >= LOOP_MINUTES.min) {
          loop = { instruction, everyMinutes: Math.min(every, LOOP_MINUTES.max), reason };
        }
      } else if (lower.startsWith('task:') && !firstTask) {
        const [title = '', prompt = '', reason = ''] = this.fields(line, 'task:');
        if (prompt)
          firstTask = {
            title: this.oracleText.clip(title || prompt, TASK_TITLE_CHARS),
            prompt,
            reason,
          };
      } else if (lower.startsWith('note:') && notes.length < MAX_STARTER_NOTES) {
        const [kind = '', text = ''] = this.fields(line, 'note:');
        const known = NOTEBOOK_KINDS.find((each) => each === kind.toLowerCase());
        if (known && text) notes.push({ kind: known, text: text.slice(0, ENTRY_TEXT_MAX) });
      } else if (lower.startsWith('spec:') && spec.length < MAX_STARTER_REQUIREMENTS) {
        const requirement = this.requirementOf(this.fields(line, 'spec:'));
        if (requirement) spec.push(requirement);
      } else if (lower.startsWith('playbook:') && !playbook) {
        const [name = ''] = this.fields(line, 'playbook:');
        playbook = this.findPlaybookNamed(playbooks, name);
      }
    }
    if (hires.length === 0 && !firstTask)
      return Fail(new OracleFailure('the model proposed no team'));
    return Ok({
      hires,
      autonomy,
      ...(loop ? { loop } : {}),
      ...(firstTask
        ? { firstTask: playbook ? { ...firstTask, playbookId: playbook.id } : firstTask }
        : {}),
      ...(notes.length > 0 ? { notes } : {}),
      ...(spec.length > 0 ? { spec } : {}),
    });
  }

  /**
   * The first spec's capabilities, as proposals: the requirements switched on, grouped by capability name in any case,
   * each in the order it came in. The interview says no more of a capability than its name.
   */
  specDraftsOf(requirements: readonly StarterRequirement[]): CapabilityDraft[] {
    const drafts = new Map<string, CapabilityDraft>();
    for (const requirement of requirements.filter((each) => each.on !== false)) {
      const name = requirement.capability.trim();
      const key = name.toLowerCase();
      const draft = drafts.get(key) ?? { name, description: '', requirements: [] };
      drafts.set(key, {
        ...draft,
        requirements: [
          ...draft.requirements,
          {
            title: requirement.title,
            statement: requirement.statement,
            scenarios: [{ when: requirement.when, then: requirement.then }],
          },
        ],
      });
    }
    return [...drafts.values()];
  }

  /**
   * A requirement read from a spec line's parts; a line missing a part, with one more, or with one over its limit, is left
   * out rather than cut, since a cut sentence may say something else.
   */
  private requirementOf(parts: readonly string[]): StarterRequirement | undefined {
    if (parts.length !== SPEC_LINE_PARTS) return undefined;
    const [capability = '', title = '', statement = '', when = '', then = ''] = parts;
    const fits = (text: string, max: number) => text.length > 0 && text.length <= max;
    const valid =
      fits(capability, CAPABILITY_NAME_MAX) &&
      fits(title, REQUIREMENT_TITLE_MAX) &&
      fits(statement, REQUIREMENT_STATEMENT_MAX) &&
      fits(when, SCENARIO_PART_MAX) &&
      fits(then, SCENARIO_PART_MAX);
    return valid ? { capability, title, statement, when, then } : undefined;
  }
}
