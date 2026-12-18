import { TestModels } from '../../../test/TestModels';

const models = new TestModels();
const departments = [
  { id: 'eng', name: 'Engineering', work: ['Builds things', 'Tests things'] },
  { id: 'docs', name: 'Docs', work: [] },
];

describe('DepartmentFit', () => {
  describe('departmentFitInstruction', () => {
    it('numbers the departments with their work and asks for one number', () => {
      // Act
      const instruction = models.departmentFit.departmentFitInstruction(
        { title: 'Release manager', description: 'Ships releases' },
        'release-manager',
        departments,
      );

      // Assert
      expect({
        opens: instruction.startsWith(
          'An office is hiring its first person of the agent type "Release manager" (release-manager), who does this work: Ships releases\n\n',
        ),
        list: instruction.includes('1. Engineering — Builds things; Tests things\n2. Docs\n\n'),
        ends: instruction.endsWith('or 0 for a department of its own, and nothing else.'),
      }).toEqual({ opens: true, list: true, ends: true });
    });
  });

  describe('parseDepartmentFit', () => {
    it.each([
      ['2', 'docs'],
      ['Department 1.', 'eng'],
      ['0', undefined],
      ['3', undefined],
      ['its own', undefined],
    ])('reads %j', (answer, id) => {
      expect(models.departmentFit.parseDepartmentFit(answer, departments)).toBe(id);
    });
  });
});
