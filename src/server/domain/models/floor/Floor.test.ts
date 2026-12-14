import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';

import { DEPARTMENT_COLORS } from '#shared/kernel/DepartmentColor';
import {
  addDepartment,
  createFloor,
  DIRECTOR_DEPARTMENT,
  directorDepartment,
  type Floor,
  findDepartment,
  inLiftOrder,
  moveFloor,
  removeDepartment,
  renameFloor,
  updateDepartment,
} from './Floor';
import { DepartmentHasStaffFailure } from './failures/DepartmentHasStaffFailure';
import { DepartmentNameTakenFailure } from './failures/DepartmentNameTakenFailure';
import { DepartmentNotFoundFailure } from './failures/DepartmentNotFoundFailure';
import { FloorNotFoundFailure } from './failures/FloorNotFoundFailure';
import { InvalidDepartmentNameFailure } from './failures/InvalidDepartmentNameFailure';
import { InvalidFloorFailure } from './failures/InvalidFloorFailure';

const NOW = '2026-12-11T10:00:00.000Z';

function floorWith(departments: Floor['departments'] = []): Floor {
  return { id: 'floor-1', name: 'orders-api', path: '/work/orders-api', departments, createdAt: NOW };
}

describe('Floor', () => {
  describe('the lift', () => {
    const floors = ['a', 'b', 'c'].map((id) => ({ ...floorWith(), id }));

    it('lists the floors the user placed by their place, then the others as they were opened', () => {
      // Act
      const ordered = inLiftOrder([
        { ...floors[0]!, position: 1 },
        floors[1]!,
        { ...floors[2]!, position: 0 },
        floors[1]!,
      ]);

      // Assert
      expect(ordered.map((floor) => floor.id)).toEqual(['c', 'a', 'b', 'b']);
    });

    it('moves a floor to a level and numbers the floors whose place changed, keeping it within the lift', () => {
      // Act
      const [down] = moveFloor(floors, 'c', 0);
      const [top] = moveFloor([{ ...floors[0]!, position: 0 }, ...floors.slice(1)], 'a', 99);
      const [, missing] = moveFloor(floors, 'nope', 0);
      const [low] = moveFloor(floors, 'b', -3);
      const [stay] = moveFloor(
        floors.map((floor, position) => ({ ...floor, position })),
        'b',
        1,
      );

      // Assert
      const placed = (moved: readonly Floor[] | undefined) => moved?.map((floor) => `${floor.id}${floor.position}`);
      expect({ down: placed(down), top: placed(top), missing, low: placed(low), stay }).toEqual({
        down: ['c0', 'a1', 'b2'],
        top: ['b0', 'c1', 'a2'],
        missing: new FloorNotFoundFailure('nope'),
        low: ['b0', 'a1', 'c2'],
        stay: [],
      });
    });
  });

  describe('renameFloor', () => {
    it('renames a floor with a trimmed name', () => {
      const [floor] = createFloor({ id: 'floor-1', path: '/work/orders-api', now: NOW });

      expect(renameFloor(floor!, ' Orders ')).toEqual(Ok({ ...floor!, name: 'Orders' }));
    });

    it('refuses an empty or very long name', () => {
      const [floor] = createFloor({ id: 'floor-1', path: '/work/orders-api', now: NOW });

      expect(renameFloor(floor!, ' ')).toEqual(Fail(new InvalidFloorFailure('A floor name has 1 to 60 characters.')));
      expect(renameFloor(floor!, 'x'.repeat(61))).toEqual(
        Fail(new InvalidFloorFailure('A floor name has 1 to 60 characters.')),
      );
    });
  });

  describe('createFloor', () => {
    describe('happy path', () => {
      it('names the floor after the folder it opens', () => {
        const [floor] = createFloor({ id: 'floor-1', path: '/work/orders-api', now: NOW });

        expect(floor).toEqual({
          id: 'floor-1',
          name: 'orders-api',
          path: '/work/orders-api',
          departments: [],
          createdAt: NOW,
          interview: { state: 'pending' },
        });
      });

      it('names a floor at the root after the path itself', () => {
        const [floor] = createFloor({ id: 'floor-1', path: '/', now: NOW });

        expect(floor!.name).toBe('/');
      });

      it('takes the last segment of a Windows path as the name', () => {
        const [floor] = createFloor({ id: 'floor-1', path: 'C:\\work\\billing\\', now: NOW });

        expect(floor!.name).toBe('billing');
      });

      it('keeps the given name when there is one', () => {
        const [floor] = createFloor({ id: 'floor-1', path: '/work/orders-api', name: '  Orders  ', now: NOW });

        expect(floor!.name).toBe('Orders');
      });
    });

    describe('error handling', () => {
      it('refuses an empty path', () => {
        const [, failure] = createFloor({ id: 'floor-1', path: '   ', now: NOW });

        expect(failure).toEqual(new InvalidFloorFailure('A floor needs a folder.'));
      });

      it('refuses a relative path', () => {
        const [, failure] = createFloor({ id: 'floor-1', path: 'work/orders', now: NOW });

        expect(failure).toEqual(new InvalidFloorFailure('A floor needs an absolute folder path.'));
      });
    });
  });

  describe('directorDepartment', () => {
    it("adds the director's office in the first free colour, and gives it back the second time", () => {
      // Arrange
      const start = floorWith([{ id: 'dep-1', name: 'Engineering', color: DEPARTMENT_COLORS[0] }]);

      // Act
      const first = directorDepartment(start, { id: 'dep-d' });
      const second = directorDepartment(first.floor, { id: 'dep-other' });

      // Assert
      expect({ first, second: second.department, departments: second.floor.departments.length }).toEqual({
        first: {
          floor: { ...start, departments: [...start.departments, first.department] },
          department: { id: 'dep-d', name: DIRECTOR_DEPARTMENT, color: DEPARTMENT_COLORS[1], director: true },
        },
        second: first.department,
        departments: 2,
      });
    });

    it('takes another name when a department of the floor already has it', () => {
      // Arrange
      const start = floorWith([
        { id: 'dep-1', name: DIRECTOR_DEPARTMENT, color: DEPARTMENT_COLORS[0] },
        { id: 'dep-2', name: `${DIRECTOR_DEPARTMENT} 2`, color: DEPARTMENT_COLORS[1] },
      ]);

      // Act
      const { department } = directorDepartment(start, { id: 'dep-d' });

      // Assert
      expect(department.name).toBe(`${DIRECTOR_DEPARTMENT} 3`);
    });
  });

  describe('addDepartment', () => {
    describe('happy path', () => {
      it('adds a department with the first free colour', () => {
        const [floor] = addDepartment(floorWith(), { id: 'dep-1', name: ' Engineering ' });

        expect(floor!.departments).toEqual([{ id: 'dep-1', name: 'Engineering', color: DEPARTMENT_COLORS[0] }]);
      });

      it('skips colours already used by other departments', () => {
        const start = floorWith([{ id: 'dep-1', name: 'Engineering', color: DEPARTMENT_COLORS[0] }]);

        const [floor] = addDepartment(start, { id: 'dep-2', name: 'Quality' });

        expect(floor!.departments[1]).toEqual({ id: 'dep-2', name: 'Quality', color: DEPARTMENT_COLORS[1] });
      });

      it('cycles colours when every colour is taken', () => {
        const all = DEPARTMENT_COLORS.map((color, index) => ({ id: `dep-${index}`, name: `D${index}`, color }));

        const [floor] = addDepartment(floorWith(all), { id: 'dep-x', name: 'Extra' });

        expect(floor!.departments.at(-1)!.color).toBe(DEPARTMENT_COLORS[all.length % DEPARTMENT_COLORS.length]);
      });

      it('keeps a default agent type when given', () => {
        const [floor] = addDepartment(floorWith(), { id: 'dep-1', name: 'QA', defaultAgentTypeId: 'tester' });

        expect(floor!.departments[0]!.defaultAgentTypeId).toBe('tester');
      });
    });

    describe('error handling', () => {
      it('refuses a blank name', () => {
        const [, failure] = addDepartment(floorWith(), { id: 'dep-1', name: '  ' });

        expect(failure).toEqual(new InvalidDepartmentNameFailure(''));
      });

      it('refuses a name longer than 40 characters', () => {
        const name = 'x'.repeat(41);

        const [, failure] = addDepartment(floorWith(), { id: 'dep-1', name });

        expect(failure).toEqual(new InvalidDepartmentNameFailure(name));
      });

      it('refuses a name another department has, in any case', () => {
        const start = floorWith([{ id: 'dep-1', name: 'Engineering', color: 'violet' }]);

        const [, failure] = addDepartment(start, { id: 'dep-2', name: 'engineering' });

        expect(failure).toEqual(new DepartmentNameTakenFailure('engineering'));
      });
    });
  });

  describe('updateDepartment', () => {
    const start = floorWith([
      { id: 'dep-1', name: 'Engineering', color: 'violet' },
      { id: 'dep-2', name: 'Quality', color: 'emerald' },
    ]);

    describe('happy path', () => {
      it('renames a department and changes its colour and default type', () => {
        const [floor] = updateDepartment(start, 'dep-1', { name: 'Platform', color: 'sky', defaultAgentTypeId: 'dev' });

        expect(floor!.departments[0]).toEqual({
          id: 'dep-1',
          name: 'Platform',
          color: 'sky',
          defaultAgentTypeId: 'dev',
        });
      });

      it('keeps its own name when renamed to the same name', () => {
        const [floor] = updateDepartment(start, 'dep-1', { name: 'ENGINEERING' });

        expect(floor!.departments[0]!.name).toBe('ENGINEERING');
      });

      it('clears the default agent type when given null', () => {
        const withDefault = floorWith([{ id: 'dep-1', name: 'Eng', color: 'violet', defaultAgentTypeId: 'dev' }]);

        const [floor] = updateDepartment(withDefault, 'dep-1', { defaultAgentTypeId: null });

        expect(floor!.departments[0]).toEqual({ id: 'dep-1', name: 'Eng', color: 'violet' });
      });
    });

    describe('error handling', () => {
      it('fails for an unknown department', () => {
        const [, failure] = updateDepartment(start, 'nope', { name: 'X' });

        expect(failure).toEqual(new DepartmentNotFoundFailure('nope'));
      });

      it('refuses a name another department has', () => {
        const [, failure] = updateDepartment(start, 'dep-1', { name: 'quality' });

        expect(failure).toEqual(new DepartmentNameTakenFailure('quality'));
      });

      it('refuses a blank name', () => {
        const [, failure] = updateDepartment(start, 'dep-1', { name: '' });

        expect(failure).toEqual(new InvalidDepartmentNameFailure(''));
      });
    });
  });

  describe('removeDepartment', () => {
    const start = floorWith([{ id: 'dep-1', name: 'Engineering', color: 'violet' }]);

    it('removes an empty department', () => {
      const [floor] = removeDepartment(start, 'dep-1', 0);

      expect(floor!.departments).toEqual([]);
    });

    it('refuses to remove a department where people sit', () => {
      const [, failure] = removeDepartment(start, 'dep-1', 2);

      expect(failure).toEqual(new DepartmentHasStaffFailure('dep-1'));
    });

    it('fails for an unknown department', () => {
      const [, failure] = removeDepartment(start, 'nope', 0);

      expect(failure).toEqual(new DepartmentNotFoundFailure('nope'));
    });
  });

  describe('findDepartment', () => {
    it('finds a department by id', () => {
      const floor = floorWith([{ id: 'dep-1', name: 'Engineering', color: 'violet' }]);

      expect(findDepartment(floor, 'dep-1')).toEqual({ id: 'dep-1', name: 'Engineering', color: 'violet' });
      expect(findDepartment(floor, 'other')).toBeUndefined();
    });
  });
});
