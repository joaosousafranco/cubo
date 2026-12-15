import { isValidLook, LOOK_RANGES, lookFromSeed } from '#shared/kernel/Look';
import { InvalidStaffFailure } from './failures/InvalidStaffFailure';
import { hireStaffMember, type StaffMember, updateStaffMember } from './StaffMember';

const NOW = '2026-12-11T10:00:00.000Z';
const LOOK = { skin: 1, hair: 2, hairStyle: 3, shirt: 4, accessory: 0 };

function hire(overrides: { name?: string; modelId?: string; effort?: string } = {}): StaffMember {
  const [member] = hireStaffMember({
    id: 's1',
    floorId: 'f1',
    departmentId: 'd1',
    agentTypeId: 'software-engineer',
    name: overrides.name ?? 'Rita',
    look: LOOK,
    now: NOW,
    autoHired: false,
    ...(overrides.modelId ? { modelId: overrides.modelId } : {}),
    ...(overrides.effort ? { effort: overrides.effort } : {}),
  });
  return member!;
}

describe('StaffMember', () => {
  describe('hireStaffMember', () => {
    it('hires a person', () => {
      expect(hire({ name: ' Rita ', modelId: 'opus', effort: 'high' })).toEqual({
        id: 's1',
        floorId: 'f1',
        departmentId: 'd1',
        name: 'Rita',
        look: LOOK,
        agentTypeId: 'software-engineer',
        modelId: 'opus',
        effort: 'high',
        notes: '',
        hiredAt: NOW,
        autoHired: false,
      });
    });

    it('refuses an empty name', () => {
      const [, failure] = hireStaffMember({
        id: 's1',
        floorId: 'f1',
        departmentId: 'd1',
        agentTypeId: 'dev',
        name: ' ',
        look: LOOK,
        now: NOW,
        autoHired: true,
      });

      expect(failure).toEqual(new InvalidStaffFailure('A name has 1 to 30 characters.'));
    });
  });

  describe('updateStaffMember', () => {
    it('changes what is given and keeps the rest', () => {
      const [updated] = updateStaffMember(hire({ modelId: 'opus', effort: 'high' }), {
        name: 'Rita A.',
        notes: ' Prefers small PRs ',
        agentTypeId: 'tester',
        departmentId: 'd2',
        look: { ...LOOK, shirt: 7 },
      });

      expect(updated).toEqual({
        ...hire({ modelId: 'opus', effort: 'high' }),
        name: 'Rita A.',
        notes: 'Prefers small PRs',
        agentTypeId: 'tester',
        departmentId: 'd2',
        look: { ...LOOK, shirt: 7 },
      });
    });

    it('sets and clears the model', () => {
      const [withModel] = updateStaffMember(hire(), { modelId: 'sonnet' });
      const [withoutModel] = updateStaffMember(withModel!, { modelId: null });

      expect(withModel!.modelId).toBe('sonnet');
      expect(withoutModel).toEqual(hire());
    });

    it('sets and clears the effort', () => {
      // Act
      const [withEffort] = updateStaffMember(hire(), { effort: 'high' });
      const [withoutEffort] = updateStaffMember(withEffort!, { effort: null });

      // Assert
      expect({ set: withEffort!.effort, cleared: withoutEffort }).toEqual({ set: 'high', cleared: hire() });
    });

    it.each([
      [{ name: '' }, 'A name has 1 to 30 characters.'],
      [{ look: { ...LOOK, skin: 99 } }, 'That look is not one the office can draw.'],
      [{ notes: 'x'.repeat(4001) }, 'Personal notes have at most 4000 characters.'],
    ])('refuses %o', (changes, reason) => {
      const [, failure] = updateStaffMember(hire(), changes);

      expect(failure).toEqual(new InvalidStaffFailure(reason));
    });
  });
});

describe('Look', () => {
  it('derives the same valid look from the same seed', () => {
    const look = lookFromSeed('rita');

    expect(lookFromSeed('rita')).toEqual(look);
    expect(isValidLook(look)).toBe(true);
  });

  it('derives different looks from different seeds', () => {
    const looks = new Set(['a', 'b', 'c', 'd', 'e', 'f'].map((seed) => JSON.stringify(lookFromSeed(seed))));

    expect(looks.size).toBeGreaterThan(1);
  });

  it('rejects looks outside the ranges', () => {
    expect(isValidLook({ ...LOOK, accessory: LOOK_RANGES.accessory })).toBe(false);
    expect(isValidLook({ ...LOOK, hair: 1.5 })).toBe(false);
  });
});
