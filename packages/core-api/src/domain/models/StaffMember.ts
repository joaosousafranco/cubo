import type { Look } from '@cubo/contract/kernel/Look';

export type StaffMember = {
  readonly id: string;
  readonly floorId: string;
  readonly departmentId: string;
  readonly name: string;
  readonly look: Look;
  readonly agentTypeId: string;
  readonly modelId?: string;
  /** How hard they think: an effort level of their model; left out, the harness's own. */
  readonly effort?: string;
  readonly notes: string;
  readonly hiredAt: string;
  readonly autoHired: boolean;
};

export type StaffChanges = {
  readonly name?: string;
  readonly look?: Look;
  readonly agentTypeId?: string;
  readonly departmentId?: string;
  readonly modelId?: string | null;
  readonly effort?: string | null;
  readonly notes?: string;
};
