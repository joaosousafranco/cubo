import type { TeamworkMode } from '@cubo/contract/kernel/Teamwork';
import { Injectable } from '@nestjs/common';
import type { AgentType } from './AgentType';
import type { Department, Floor } from './Floor';
import { DIRECTOR_SECTION } from './LeadAnswer';
import type { Skill } from './Skill';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SkillFiles } from './SkillFiles';
import type { StaffMember } from './StaffMember';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SUB_TASK_SECTION, Teamwork } from './Teamwork';

/** For a type whose work repeats: without it, a person told to "wait and repeat" ends the turn as done, or waits in it. */
export const RECURRENT_SECTION = `## Your work repeats

Your work is done again and again, not once. In your first turn on a task, do one round. Before you end the turn, call
the office tool \`schedule_repeat\` with what to do at each run, on its own, and the interval your instructions give
(30 to 86400 seconds). After each turn the office sends you that instruction as "[Scheduled run N] …".

- **Each run**: do the round, say in a line what you did or that nothing changed, then end the turn.
- **Never wait, sleep or loop inside a turn.** Wherever these instructions say to wait, poll or repeat, the schedule does it.
- **Pace**: slow down or speed up with \`schedule_next\` or a new \`schedule_repeat\`. Call \`schedule_stop\` only when the
  user asks or the work is over.
- **The user**: when you need them (to sign in, to grant access), ask and end the turn. The runs carry on after they
  reply. A question holds the runs until then, so decide everything else yourself, and say in the report what you decided.
- **Single round**: the user says the task is a single round → do not repeat it.

Each run starts by looking. Read what you check (the page, the chat, the file) and decide from that alone, never from the
instruction. A run that has read nothing has not found "nothing new". Every run is the same conversation: you remember
the earlier runs and what you found in them. To carry something from run to run (the last message seen, a count), write
it in plain words in a new instruction with \`schedule_repeat\`.`;

/**
 * For every type whose people may run commands: work a program does exactly goes to a script, not through the model, which
 * is slower, costs more and can misread. The script runs with the tools the person already has; the office runs none.
 */
export const SCRIPTS_SECTION = `## Deterministic work goes to a script

Work a program can do exactly, such as reading, filtering, counting, joining, converting or checking many rows, files or
records, you do with a short script that you write and run with your own tools. Then read only its result. Never pull the
raw data into the conversation to work through it yourself: a script is faster, cheaper and does not misread.
- Example: a database with hundreds of rows → query it or script it for only what the task needs, then reason on that.
- Keep the judgment for yourself: what to ask of the data, and what its answer means.
- Look for it without being asked. While you work, notice what you do by hand that gives the same answer every time:
  counting, comparing, converting, extracting, checking. That is work for a script.
- The strongest signal is work that repeats across tasks on this floor: in a task that repeats (on a schedule, a loop or an
  automation), or that matches an earlier task's work you can see in the notebook, the kept scripts or linked tasks. When
  your task is a later run of a repeating task, the work you did by hand last time is work you will do again.
- A script worth running again → propose it, without waiting for the user to ask. One that belongs to the project (its own
  tooling, which the team would use) → suggest it for the repository, as a change the user reviews. One that is this
  floor's own helper → write it in .cubo/scripts/ in your folder and propose keeping it with scripts_propose. Fill \`saves\`
  with what it saves, in one sentence (for example how long it runs and the tokens the work took by hand), and \`uses\` with
  the tools it needs. In your reply, say in one sentence why the work is deterministic. Write the script with tools you
  already have or the project already uses. A kept script takes its inputs as arguments: no paths of your own folder, no
  secrets written in.
- Your task starts with the kept scripts, when the floor has any. One that fits → run it instead of writing it again. One
  that almost fits → run it, or propose a new version under the same name.`;

/** The heading of the last section of a person's instructions: who they are, apart from what their type shares. */
export const WHO_YOU_ARE = '## Who you are';

/** Composes the instructions a person of an agent type works by. */
@Injectable()
export class Instructions {
  constructor(
    private readonly skillFiles: SkillFiles,
    private readonly teamwork: Teamwork,
  ) {}

  /** What a type's people may not do, so they do not try: the office refuses it when their harness asks. */
  abilitiesSection(agentType: Pick<AgentType, 'mayWrite' | 'mayRun'>): string | undefined {
    const not = [
      agentType.mayWrite === false ? 'write, move or delete files' : '',
      agentType.mayRun === false ? 'run commands' : '',
    ].filter(Boolean);
    if (not.length === 0) return undefined;
    return `## What you may do\nYou may read and search, but not ${not.join(' or ')}: the office refuses it. Work that needs it → give it to a colleague who may, or say what is needed.`;
  }

  /**
   * The system prompt of a person of an agent type. Everything people of one type on one floor share comes first, in a
   * fixed order (the type's instructions, its skills, its colleagues, scripts, what it may not do, repeating work), so
   * their harness's prompt cache can reuse it across people; what is the person's or the task's own (name, department,
   * notes, the director's seat, a sub-task) comes last, under "Who you are".
   */
  composeInstructions(input: {
    floor: Floor;
    department?: Department;
    agentType: AgentType;
    member: StaffMember;
    /** Every agent type in the office: a task's person can give work to colleagues of the others. */
    agentTypes?: readonly AgentType[];
    /** The task is part of a colleague's task, and cannot give work out. */
    subTask?: boolean;
    /** How the office has people share their tasks with colleagues. */
    teamwork?: TeamworkMode;
    /** The library's skills its agent type uses. */
    skills?: readonly Pick<Skill, 'id' | 'description' | 'userInvocable'>[];
  }): string {
    const { floor, department, agentType, member } = input;
    const colleagues = input.subTask
      ? undefined
      : this.teamwork.colleaguesSection(agentType, input.agentTypes ?? [], input.teamwork);
    const shared = [
      `You work at Cubo, on the floor "${floor.name}" (${floor.path}), as a person of the agent type ${agentType.title}. The section "Who you are", near the end, says which person you are.`,
      agentType.instructions,
      this.skillFiles.skillsSection(input.skills ?? []) ?? '',
      colleagues ?? '',
      agentType.mayRun === false ? '' : SCRIPTS_SECTION,
      this.abilitiesSection(agentType) ?? '',
      agentType.recurrent ? RECURRENT_SECTION : '',
    ];
    const where = department ? `, in the ${department.name} department` : '';
    const own = [
      [
        WHO_YOU_ARE,
        `You are ${member.name}, of the agent type ${agentType.title}${where}.`,
        member.notes ? `Notes for ${member.name}:\n${member.notes}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
      floor.lead?.staffId === member.id ? DIRECTOR_SECTION : '',
      input.subTask ? SUB_TASK_SECTION : '',
    ];
    return [...shared, ...own].filter((section) => section.trim().length > 0).join('\n\n');
  }
}
