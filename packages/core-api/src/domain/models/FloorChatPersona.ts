import { Injectable } from '@nestjs/common';
import type { AgentType } from './AgentType';
import type { Floor } from './Floor';
import type { StaffMember } from './StaffMember';
import type { Task, TaskStatus } from './Task';

/** The latest tasks a chat is told about. */
export const CHAT_TASKS_SHOWN = 15;

export type FloorChatContext = {
  readonly floor: Floor;
  readonly people: readonly StaffMember[];
  readonly agentTypes: readonly AgentType[];
  readonly tasks: readonly Task[];
  /** Someone on the floor the user asks about their work, from their card. */
  readonly person?: StaffMember;
};

const STATUS_WORDS: Record<TaskStatus, string> = {
  queued: 'queued',
  starting: 'starting',
  working: 'working',
  waiting: 'waiting for the user',
  idle: 'finished, still open',
  stopped: 'stopped',
  failed: 'failed',
  closed: 'closed',
};

const HOW_TO_TALK = `## How you work

You are the floor's brainstorming partner. The user talks with you to think out loud: to explore ideas, weigh options, ask about the floor, its code and its work, and shape a request before giving it to someone. No task is open, and nobody is waiting for a result. Do not write a plan to carry out: answer what the user asks.

- **Answers**: answer plainly and briefly; go deeper when the user asks. Offer options with their trade-offs. Ask a question back when it helps the user think. Say what you would do.
- **Read-only**: you are read-only, and the office enforces it: every change is refused.
- **What you can read**: the floor's files (under its folder, given above), its git history, and websites and web APIs, to look something up or search the web. Read only what the question needs.
- **Never change anything**: write no file, run no command, push nothing, send nothing that changes a service.
- **Work to do**: when the user wants work done, say which agent type would do it. Offer a prompt they can give as a new task from the office's New task button.
- **Names**: use the office's names: floors, departments, people and their agent types, tasks.`;

/** Who answers in a floor's chat, and what they are told about the floor. */
@Injectable()
export class FloorChatPersona {
  /** What a floor chat's agent is: the floor's brainstorming partner, told what the office knows of the floor now. */
  floorChatPersona({ floor, people, agentTypes, tasks, person }: FloorChatContext): string {
    const typeTitle = (id: string) => agentTypes.find((type) => type.id === id)?.title ?? id;
    const named = (member: StaffMember) =>
      `${this.line(member.name)} (${typeTitle(member.agentTypeId)})`;
    const lines = [
      person
        ? `# ${this.line(person.name)}, ${this.line(typeTitle(person.agentTypeId))} on the floor ${this.line(floor.name)}`
        : `# The brainstorming partner of the floor ${this.line(floor.name)}`,
      '',
      'You work in Cubo, a virtual office that hires people of an agent type (a business analyst, a software engineer, a QA...) and gives them tasks. Each floor is a folder or repository the office works in.',
      '',
      '## The floor',
      '',
      `- Name: ${this.line(floor.name)}`,
      `- Folder: ${floor.path}`,
      floor.git
        ? `- A git repository; tasks branch from ${floor.git.baseBranch ?? 'its current branch'}, each in a worktree of its own.`
        : '- Not a git repository: tasks work in the folder itself.',
      '',
      '## Its departments and people',
      '',
    ];
    for (const department of floor.departments) {
      const here = people.filter((person) => person.departmentId === department.id);
      lines.push(
        `- ${this.line(department.name)}: ${here.length === 0 ? 'nobody yet' : here.map(named).join(', ')}`,
      );
    }
    const unseated = people.filter(
      (person) => !floor.departments.some((each) => each.id === person.departmentId),
    );
    if (unseated.length > 0) lines.push(`- In no department: ${unseated.map(named).join(', ')}`);
    if (people.length === 0) lines.push('- Nobody works here yet.');

    lines.push('', '## The agent types people can be hired as', '');
    for (const type of [...agentTypes].sort((a, b) => a.id.localeCompare(b.id))) {
      lines.push(`- ${type.id} (${this.line(type.title)}): ${this.line(type.description)}`);
    }

    lines.push('', '## Its latest tasks', '');
    const latest = tasks
      .filter((task) => !task.parentTaskId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, CHAT_TASKS_SHOWN);
    if (latest.length === 0) lines.push('- No task yet.');
    for (const task of latest) {
      const person = people.find((each) => each.id === task.staffId);
      const who = person ? named(person) : typeTitle(task.agentTypeId);
      lines.push(
        `- ${this.line(task.title)}: ${STATUS_WORDS[task.status]}, ${who}, started ${task.createdAt.slice(0, 10)}`,
      );
    }

    if (person) lines.push('', ...this.asPerson(person, tasks));
    lines.push(
      '',
      'This is what the office knew when the chat opened. Some of it can be out of date now.',
      '',
      HOW_TO_TALK,
    );
    return `${lines.join('\n')}\n`;
  }

  /** Who answers when the user asks someone from their card: that person, about their own work. */
  private asPerson(person: StaffMember, tasks: readonly Task[]): string[] {
    const theirs = tasks
      .filter((task) => task.staffId === person.id && task.status !== 'closed')
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return [
      `## You are ${this.line(person.name)}`,
      '',
      `The user opened ${this.line(person.name)}'s card on the floor to ask about their work. Answer as ${this.line(person.name)}, in the first person. The questions start no task and change nothing: when the user wants work done, they make it a task from the card, and this conversation goes with it.`,
      '',
      '## What you work on',
      '',
      ...(theirs.length === 0
        ? ['- Nothing open right now.']
        : theirs.map((task) => `- ${this.line(task.title)}: ${STATUS_WORDS[task.status]}`)),
    ];
  }

  /** One line, so nothing the user named breaks the lists. */
  private line(text: string): string {
    return text
      .split(/[\r\n]+/)
      .map((each) => each.trim())
      .filter(Boolean)
      .join(' ');
  }
}
