import type { PlaybookStep } from '#shared/kernel/Playbooks';

import type { Connector } from '../connector/Connector';
import type { Floor } from '../floor/Floor';
import type { Playbook } from '../playbook/Playbook';
import type { Rule } from '../rule/Rule';
import type { StaffMember } from '../staff/StaffMember';
import type { Task } from '../task/Task';

/** Agent types that moved to another id: the old id, and the new. */
export type TypeMoves = ReadonlyMap<string, string>;

/** The id a type goes by now. */
export function movedId(id: string, moves: TypeMoves): string {
  return moves.get(id) ?? id;
}

/** The ids as they go by now, each once. */
export function movedIds(ids: readonly string[], moves: TypeMoves): readonly string[] {
  return [...new Set(ids.map((id) => movedId(id, moves)))];
}

export function moveStaff(member: StaffMember, moves: TypeMoves): StaffMember {
  return { ...member, agentTypeId: movedId(member.agentTypeId, moves) };
}

/** A floor's departments, the types it removed and its dials per type, under the types' ids now. */
export function moveFloor(floor: Floor, moves: TypeMoves): Floor {
  const departments = floor.departments.map((department) =>
    department.defaultAgentTypeId
      ? { ...department, defaultAgentTypeId: movedId(department.defaultAgentTypeId, moves) }
      : department,
  );
  const typeDials = floor.typeDials
    ? Object.fromEntries(Object.entries(floor.typeDials).map(([id, preset]) => [movedId(id, moves), preset]))
    : undefined;
  return {
    ...floor,
    departments,
    ...(typeDials ? { typeDials } : {}),
    ...(floor.hiddenTypes ? { hiddenTypes: movedIds(floor.hiddenTypes, moves) } : {}),
  };
}

function moveSteps(steps: readonly PlaybookStep[], moves: TypeMoves): readonly PlaybookStep[] {
  return steps.map((step) =>
    step.who.kind === 'agentType'
      ? { ...step, who: { kind: 'agentType', agentTypeId: movedId(step.who.agentTypeId, moves) } }
      : step,
  );
}

/** A task's type, and its playbook's steps as they were when it started. */
export function moveTask(task: Task, moves: TypeMoves): Task {
  return {
    ...task,
    agentTypeId: movedId(task.agentTypeId, moves),
    ...(task.playbook ? { playbook: { ...task.playbook, steps: moveSteps(task.playbook.steps, moves) } } : {}),
  };
}

export function moveRule(rule: Rule, moves: TypeMoves): Rule {
  return rule.agentTypeId ? { ...rule, agentTypeId: movedId(rule.agentTypeId, moves) } : rule;
}

export function moveConnector(connector: Connector, moves: TypeMoves): Connector {
  return connector.agentTypeIds ? { ...connector, agentTypeIds: movedIds(connector.agentTypeIds, moves) } : connector;
}

const WHO_LINE = /^(Who:[ \t]*)(\S+)([ \t]*)$/gim;

/** A playbook's steps, and the `Who:` lines of its PLAYBOOK.md, under the types' ids now. */
export function movePlaybook(playbook: Playbook, moves: TypeMoves): Playbook {
  const text = playbook.text.replace(
    WHO_LINE,
    (_line, head: string, id: string, tail: string) => `${head}${movedId(id, moves)}${tail}`,
  );
  return { ...playbook, steps: moveSteps(playbook.steps, moves), text };
}
