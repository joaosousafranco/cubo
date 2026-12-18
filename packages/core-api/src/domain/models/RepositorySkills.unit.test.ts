import { TestModels } from '../../../test/TestModels';

const models = new TestModels();
const skill = (name: string, description = `Does ${name}`) =>
  `---\nname: ${name}\ndescription: ${description}\n---\n\nBody`;

describe('RepositorySkills', () => {
  describe('repositorySkills', () => {
    it('reads the valid skills by name, nearest the top first, sorted', () => {
      // Arrange
      const files = [
        { path: 'deep/nested/lint/SKILL.md', text: skill('lint', 'Deeper'), files: 0 },
        { path: 'skills/lint/SKILL.md', text: skill('lint'), files: 2 },
        { path: 'skills/broken/SKILL.md', text: 'no frontmatter', files: 0 },
        { path: 'SKILL.md', text: skill('alpha'), files: 0 },
      ];

      // Act
      const skills = models.repositorySkills.repositorySkills(files);

      // Assert
      expect(
        skills.map(({ name, description, folder }) => ({ name, description, folder })),
      ).toEqual([
        { name: 'alpha', description: 'Does alpha', folder: '' },
        { name: 'lint', description: 'Does lint', folder: 'skills/lint' },
      ]);
    });
  });

  describe('skillNamed', () => {
    it("finds a skill by its folder's name first, then by its manifest's name", () => {
      // Arrange
      const skills = models.repositorySkills.repositorySkills([
        { path: 'Design/SKILL.md', text: skill('visual-design'), files: 0 },
        { path: 'tools/SKILL.md', text: skill('lint'), files: 0 },
      ]);

      // Act
      const found = ['design', 'LINT', 'missing'].map(
        (name) => models.repositorySkills.skillNamed(skills, name)?.name,
      );

      // Assert
      expect(found).toEqual(['visual-design', 'lint', undefined]);
    });

    it('knows the folder of a path', () => {
      // Act
      const folders = ['SKILL.md', 'a/b/SKILL.md'].map((path) =>
        models.repositorySkills.folderOf(path),
      );

      // Assert
      expect(folders).toEqual(['', 'a/b']);
    });
  });
});
