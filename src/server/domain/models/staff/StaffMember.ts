import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { isValidLook, type Look } from '#shared/kernel/Look';
import { InvalidStaffFailure } from './failures/InvalidStaffFailure';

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

const MAX_NAME = 30;
const MAX_NOTES = 4000;

export function hireStaffMember(input: {
  id: string;
  floorId: string;
  departmentId: string;
  agentTypeId: string;
  name: string;
  look: Look;
  modelId?: string;
  effort?: string;
  now: string;
  autoHired: boolean;
}): Result<StaffMember, InvalidStaffFailure> {
  const [name, failure] = validName(input.name);
  if (failure) {
    return Fail(failure);
  }
  return Ok({
    id: input.id,
    floorId: input.floorId,
    departmentId: input.departmentId,
    name,
    look: input.look,
    agentTypeId: input.agentTypeId,
    notes: '',
    hiredAt: input.now,
    autoHired: input.autoHired,
    ...(input.modelId ? { modelId: input.modelId } : {}),
    ...(input.effort ? { effort: input.effort } : {}),
  });
}

export function updateStaffMember(
  member: StaffMember,
  changes: StaffChanges,
): Result<StaffMember, InvalidStaffFailure> {
  const [name, nameFailure] = changes.name === undefined ? Ok(member.name) : validName(changes.name);
  if (nameFailure) {
    return Fail(nameFailure);
  }
  if (changes.look && !isValidLook(changes.look)) {
    return Fail(new InvalidStaffFailure('That look is not one the office can draw.'));
  }
  const notes = changes.notes?.trim() ?? member.notes;
  if (notes.length > MAX_NOTES) {
    return Fail(new InvalidStaffFailure(`Personal notes have at most ${MAX_NOTES} characters.`));
  }
  const { modelId: currentModel, effort: currentEffort, ...rest } = member;
  const modelId = changes.modelId === undefined ? currentModel : (changes.modelId ?? undefined);
  const effort = changes.effort === undefined ? currentEffort : (changes.effort ?? undefined);
  return Ok({
    ...rest,
    name,
    notes,
    look: changes.look ?? member.look,
    agentTypeId: changes.agentTypeId ?? member.agentTypeId,
    departmentId: changes.departmentId ?? member.departmentId,
    ...(modelId ? { modelId } : {}),
    ...(effort ? { effort } : {}),
  });
}

function validName(raw: string): Result<string, InvalidStaffFailure> {
  const name = raw.trim();
  if (name.length === 0 || name.length > MAX_NAME) {
    return Fail(new InvalidStaffFailure(`A name has 1 to ${MAX_NAME} characters.`));
  }
  return Ok(name);
}
