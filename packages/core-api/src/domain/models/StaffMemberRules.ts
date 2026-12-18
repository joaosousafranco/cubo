import type { Look } from '@cubo/contract/kernel/Look';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Looks } from '@cubo/contract/kernel/Looks';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { InvalidStaffFailure } from './InvalidStaffFailure';
import type { StaffChanges, StaffMember } from './StaffMember';

const MAX_NAME = 30;

const MAX_NOTES = 4000;

/** Hires and changes staff members, checked. */
@Injectable()
export class StaffMemberRules {
  constructor(private readonly looks: Looks) {}

  hireStaffMember(input: {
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
    const [name, failure] = this.validName(input.name);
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

  updateStaffMember(
    member: StaffMember,
    changes: StaffChanges,
  ): Result<StaffMember, InvalidStaffFailure> {
    const [name, nameFailure] =
      changes.name === undefined ? Ok(member.name) : this.validName(changes.name);
    if (nameFailure) {
      return Fail(nameFailure);
    }
    if (changes.look && !this.looks.isValidLook(changes.look)) {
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

  private validName(raw: string): Result<string, InvalidStaffFailure> {
    const name = raw.trim();
    if (name.length === 0 || name.length > MAX_NAME) {
      return Fail(new InvalidStaffFailure(`A name has 1 to ${MAX_NAME} characters.`));
    }
    return Ok(name);
  }
}
