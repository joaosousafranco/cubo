import type { PlaybookStep } from '@cubo/contract/kernel/Playbooks';
import { Injectable } from '@nestjs/common';
import type { Connector } from './Connector';
import type { Floor } from './Floor';
import type { Playbook } from './Playbook';
import type { Rule } from './Rule';
import type { StaffMember } from './StaffMember';
import type { Task } from './Task';
import type { TypeMoves } from './TypeMoves';

const WHO_LINE = /^(Who:[ \t]*)(\S+)([ \t]*)$/gim;

/** Moves what names one agent type to another: its staff, floors, tasks, rules, connectors and playbooks. */
@Injectable()
export class TypeMover {
  /** The id a type goes by now. */
  movedId(id: string, moves: TypeMoves): string {
    return moves.get(id) ?? id;
  }

  /** The ids as they go by now, each once. */
  movedIds(ids: readonly string[], moves: TypeMoves): readonly string[] {
    return [...new Set(ids.map((id) => this.movedId(id, moves)))];
  }

  moveStaff(member: StaffMember, moves: TypeMoves): StaffMember {
    return { ...member, agentTypeId: this.movedId(member.agentTypeId, moves) };
  }

  /** A floor's departments, the types it removed and its dials per type, under the types' ids now. */
  moveFloor(floor: Floor, moves: TypeMoves): Floor {
    const departments = floor.departments.map((department) =>
      department.defaultAgentTypeId
        ? { ...department, defaultAgentTypeId: this.movedId(department.defaultAgentTypeId, moves) }
        : department,
    );
    const typeDials = floor.typeDials
      ? Object.fromEntries(
          Object.entries(floor.typeDials).map(([id, preset]) => [this.movedId(id, moves), preset]),
        )
      : undefined;
    return {
      ...floor,
      departments,
      ...(typeDials ? { typeDials } : {}),
      ...(floor.hiddenTypes ? { hiddenTypes: this.movedIds(floor.hiddenTypes, moves) } : {}),
    };
  }

  private moveSteps(steps: readonly PlaybookStep[], moves: TypeMoves): readonly PlaybookStep[] {
    return steps.map((step) =>
      step.who.kind === 'agentType'
        ? {
            ...step,
            who: { kind: 'agentType', agentTypeId: this.movedId(step.who.agentTypeId, moves) },
          }
        : step,
    );
  }

  /** A task's type, and its playbook's steps as they were when it started. */
  moveTask(task: Task, moves: TypeMoves): Task {
    return {
      ...task,
      agentTypeId: this.movedId(task.agentTypeId, moves),
      ...(task.playbook
        ? { playbook: { ...task.playbook, steps: this.moveSteps(task.playbook.steps, moves) } }
        : {}),
    };
  }

  moveRule(rule: Rule, moves: TypeMoves): Rule {
    return rule.agentTypeId
      ? { ...rule, agentTypeId: this.movedId(rule.agentTypeId, moves) }
      : rule;
  }

  moveConnector(connector: Connector, moves: TypeMoves): Connector {
    return connector.agentTypeIds
      ? { ...connector, agentTypeIds: this.movedIds(connector.agentTypeIds, moves) }
      : connector;
  }

  /** A playbook's steps, and the `Who:` lines of its PLAYBOOK.md, under the types' ids now. */
  movePlaybook(playbook: Playbook, moves: TypeMoves): Playbook {
    const text = playbook.text.replace(
      WHO_LINE,
      (_line, head: string, id: string, tail: string) => `${head}${this.movedId(id, moves)}${tail}`,
    );
    return { ...playbook, steps: this.moveSteps(playbook.steps, moves), text };
  }
}
