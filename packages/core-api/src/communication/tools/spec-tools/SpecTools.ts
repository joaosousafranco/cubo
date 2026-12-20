import {
  CAPABILITY_DESCRIPTION_MAX,
  CAPABILITY_NAME_MAX,
  DELTA_WHY_MAX,
  EVIDENCE_MAX,
  MAX_DELTAS,
  MAX_SCENARIOS,
  REQUIREMENT_STATEMENT_MAX,
  REQUIREMENT_TITLE_MAX,
  SCENARIO_OUTCOMES,
  SCENARIO_PART_MAX,
} from '@cubo/contract/kernel/Spec';
import { Fail, type Failure, isFailure, Ok } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { IntendedChanges } from '../../../domain/models/IntendedChanges';
import { InvalidSpecChangeFailure } from '../../../domain/models/InvalidSpecChangeFailure';
import { InvalidSpecFailure } from '../../../domain/models/InvalidSpecFailure';
import type { SpecChange } from '../../../domain/models/SpecChange';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SpecChangeText } from '../../../domain/models/SpecChangeText';
import type { Task } from '../../../domain/models/Task';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskLifecycle } from '../../../domain/models/TaskLifecycle';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorDirector } from '../../../domain/services/floor-director/FloorDirector';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SpecChangeService } from '../../../domain/services/spec-change-service/SpecChangeService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SpecService } from '../../../domain/services/spec-service/SpecService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../../../domain/services/task-journal/TaskJournal';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StaffRepository } from '../../../repositories/staff-repository/StaffRepository';
import { type OfficeTool, ToolRefusal } from '../office-tool/OfficeTool';
import { ToolFamily } from '../tool-family/ToolFamily';

/** The most scenario ids a refusal names; past it, it says how many more. */
const LISTED_SCENARIOS_MAX = 20;

/** A director's check that failed: the change stays recorded, and nobody is told. */
const ignoreCheck = (): void => undefined;

/** The longest id a tool takes. */
const ID_MAX = 100;

const SUB_TASK_REFUSAL =
  "Only your task's lead records its intended change. Say in your reply what the spec should gain or lose: it goes back to them.";

const scenarioInput = z.object({
  id: z
    .string()
    .max(ID_MAX)
    .optional()
    .describe("The scenario's id, to keep one the spec or your change already has."),
  when: z.string().max(SCENARIO_PART_MAX).describe('When this happens: the situation, in a line.'),
  // biome-ignore lint/suspicious/noThenProperty: a scenario's "then" is a plain field of the tool's input, never a thenable
  then: z.string().max(SCENARIO_PART_MAX).describe('Then this is true: the outcome, in a line.'),
});

const deltaInput = z.object({
  kind: z
    .enum(['add', 'change', 'remove'])
    .describe('add a requirement, change a kept one, or remove a kept one.'),
  capability: z
    .string()
    .max(CAPABILITY_NAME_MAX)
    .optional()
    .describe("For add: a kept capability's name or id, or a new capability's name."),
  description: z
    .string()
    .max(CAPABILITY_DESCRIPTION_MAX)
    .optional()
    .describe("For add to a new capability: the capability's description."),
  requirement: z
    .string()
    .max(ID_MAX)
    .optional()
    .describe("For change and remove: the kept requirement's id, as spec_read shows it."),
  title: z
    .string()
    .max(REQUIREMENT_TITLE_MAX)
    .optional()
    .describe("The requirement's title. Needed for add; for change, the new title if it changes."),
  statement: z
    .string()
    .max(REQUIREMENT_STATEMENT_MAX)
    .optional()
    .describe(
      'What the requirement must do, in a sentence. Needed for add; for change, the new statement if it changes.',
    ),
  scenarios: z
    .array(scenarioInput)
    .max(MAX_SCENARIOS)
    .optional()
    .describe(
      'For add, and for a change of its scenarios: each as when this happens, then this is true.',
    ),
  why: z.string().max(DELTA_WHY_MAX).optional().describe('For remove: why the requirement goes.'),
});

/**
 * The tools a person works with their floor's spec through: reading it, its task's lead recording how the task changes
 * it, and anyone on the task marking what checks found of that change's scenarios.
 */
@Injectable()
export class SpecTools extends ToolFamily {
  constructor(
    private readonly spec: SpecService,
    private readonly journal: TaskJournal,
    private readonly specChanges: SpecChangeService,
    private readonly intended: IntendedChanges,
    private readonly changeText: SpecChangeText,
    private readonly staff: StaffRepository,
    private readonly taskLifecycle: TaskLifecycle,
    private readonly director: FloorDirector,
  ) {
    super();
  }

  tools(): OfficeTool[] {
    return [
      this.define({
        name: 'spec_read',
        description:
          "Reads the floor's spec: what the floor's product does, as capabilities with requirements and scenarios. " +
          'Without a capability it answers the index your task started with; with one, by its name or id, it answers ' +
          'that capability in full, each requirement with its scenarios. Read the capabilities your work touches ' +
          'before you change them.',
        input: z.object({
          capability: z
            .string()
            .max(CAPABILITY_NAME_MAX)
            .optional()
            .describe(
              "A capability's name or id, as the index names it; leave it out for the index.",
            ),
        }),
        run: async ({ taskId }, { capability }) => {
          const task = this.journal.get(taskId);
          if (!task) return Fail(new ToolRefusal('This task is gone.'));
          const [text, notFound] = this.spec.read(task.floorId, capability);
          if (notFound) {
            const names = this.spec.keptNames(task.floorId);
            return Fail(
              new ToolRefusal(
                names
                  ? `The floor's spec has no capability "${notFound.capabilityId}". It has: ${names}.`
                  : `The floor's spec has no capability "${notFound.capabilityId}": it has none yet.`,
              ),
            );
          }
          return Ok(text);
        },
      }),
      this.define({
        name: 'spec_intend',
        description:
          "Records how your task will change the floor's spec, before you build: requirements it adds, changes or " +
          'removes, each with the scenarios that show it. Only the lead of a task records it; calling it again replaces ' +
          'the change before. An empty list records that the task changes nothing in the spec. Read the capabilities ' +
          'you touch with spec_read first, for their ids.',
        input: z.object({
          deltas: z
            .array(deltaInput)
            .max(MAX_DELTAS)
            .describe(`What the task changes in the spec, at most ${MAX_DELTAS}.`),
        }),
        run: async ({ taskId }, { deltas }) => {
          const task = this.journal.get(taskId);
          if (!task) return Fail(new ToolRefusal('This task is gone.'));
          const refusal = this.intendRefusal(task);
          if (refusal) return Fail(new ToolRefusal(refusal));
          const replaced = this.specChanges.of(task.id) !== undefined;
          const [change, failure] = await this.specChanges.intend(task, deltas);
          if (failure) return Fail(new ToolRefusal(this.refusal(failure, 'Not recorded')));
          // The director checks the change in the background: the lead is told later, if at all, and a check that
          // fails changes nothing here.
          void this.director.checkChange(task.id, change.updatedAt).catch(ignoreCheck);
          return Ok(this.recorded(change, replaced));
        },
      }),
      this.define({
        name: 'spec_verify',
        description:
          "Marks one scenario of your task's intended change to the floor's spec as verified or failed, with the " +
          "evidence: a test's name, the end of a command's output or a screenshot's path. Anyone on the task marks " +
          "them, its colleagues too; a scenario's latest mark replaces the one before.",
        input: z.object({
          scenario: z
            .string()
            .max(ID_MAX)
            .describe("The scenario's id, as the intended change shows it."),
          outcome: z
            .enum(SCENARIO_OUTCOMES)
            .describe(
              'verified when the evidence shows the scenario holds, failed when it does not.',
            ),
          evidence: z
            .string()
            .max(EVIDENCE_MAX)
            .describe(`What shows it, at most ${EVIDENCE_MAX} characters.`),
        }),
        run: async ({ taskId }, { scenario, outcome, evidence }) => {
          const task = this.journal.get(taskId);
          if (!task) return Fail(new ToolRefusal('This task is gone.'));
          const rootTaskId = task.parentTaskId ?? task.id;
          const change = this.specChanges.of(rootTaskId);
          if (!change) {
            return Fail(
              new ToolRefusal(
                'Your task has no intended change to check yet: its lead records it with spec_intend.',
              ),
            );
          }
          const ids = this.intended.scenarios(change.deltas).map((each) => each.id);
          if (!ids.includes(scenario)) {
            return Fail(new ToolRefusal(this.unknownScenario(scenario, ids)));
          }
          const [person] = task.staffId ? await this.staff.get(task.staffId) : [undefined];
          const [marked, failure] = await this.specChanges.verify(rootTaskId, {
            scenarioId: scenario,
            outcome,
            evidence,
            by: person?.name ?? 'A colleague',
            taskId,
          });
          if (failure) return Fail(new ToolRefusal(this.refusal(failure, 'Not marked')));
          const { verified, total } = this.changeText.tally(marked);
          return Ok(
            `Marked ${scenario} ${outcome}. ${verified} of ${total} ${this.plural(total, 'scenario')} verified.`,
          );
        },
      }),
    ];
  }

  /** Why a task cannot record an intended change, or nothing when it can. */
  private intendRefusal(task: Task): string | undefined {
    if (this.taskLifecycle.isSubTask(task)) return SUB_TASK_REFUSAL;
    if (task.desk) {
      return "Not recorded: the floor director's desk changes no spec; the director routes the work, and never builds it.";
    }
    if (!this.taskLifecycle.isOpen(task)) return 'Not recorded: this task is closed.';
    return undefined;
  }

  private recorded(change: SpecChange, replaced: boolean): string {
    const total = this.changeText.tally(change).total;
    return [
      `Recorded the intended change: ${change.deltas.length} ${this.plural(change.deltas.length, 'change')}, ` +
        `${total} ${this.plural(total, 'scenario')}.`,
      this.changeText.describe(change),
      ...(replaced ? ['It replaces the one before.'] : []),
      ...(change.changedAfterApproval
        ? ['The user approved the plan before this change: it shows as changed after approval.']
        : []),
    ].join('\n');
  }

  private unknownScenario(scenario: string, ids: readonly string[]): string {
    if (ids.length === 0) return `The intended change has no scenario ${scenario}: it has none.`;
    const more = ids.length - LISTED_SCENARIOS_MAX;
    const listed = ids.slice(0, LISTED_SCENARIOS_MAX).join(', ');
    return `The intended change has no scenario ${scenario}. Its scenarios: ${listed}${more > 0 ? ` … and ${more} more` : ''}.`;
  }

  private refusal(failure: Failure, not: string): string {
    if (isFailure(InvalidSpecChangeFailure)(failure) || isFailure(InvalidSpecFailure)(failure)) {
      return failure.message;
    }
    return `${not}: the office could not save it.`;
  }

  private plural(count: number, word: string): string {
    return count === 1 ? word : `${word}s`;
  }
}
