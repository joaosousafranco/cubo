import { TestModels } from '../../../test/TestModels';

const models = new TestModels();
const PAGE = 'https://skills.example/';

describe('RegistryPage', () => {
  describe('registryEntries', () => {
    it("lists the page's links to owner/repo/skill on its own site, each once, in order", () => {
      // Arrange
      const html = `
      <a href="/team/skills/frontend-design">a</a>
      <a href='/team/skills/frontend-design'>again</a>
      <a href="https://skills.example/kit/tools/lint-it/">absolute</a>
      <a href="/agent/helper">two parts</a>
      <a href="/a/b/c/d">four parts</a>
      <a href="https://elsewhere.example/x/y/z">other site</a>
      <a href="/team/skills/with?query">query</a>
      <a href="http://[bad">broken</a>`;

      // Act
      const entries = models.registryPage.registryEntries(html, PAGE);

      // Assert
      expect(entries).toEqual([
        { source: 'team/skills', name: 'frontend-design' },
        { source: 'kit/tools', name: 'lint-it' },
        { source: 'team/skills', name: 'with' },
      ]);
    });

    it('stops at 500 skills', () => {
      // Arrange
      const html = Array.from({ length: 600 }, (_, i) => `<a href="/o/r/s${i}">`).join('');

      // Act
      const entries = models.registryPage.registryEntries(html, PAGE);

      // Assert
      expect({ count: entries.length, last: entries.at(-1)?.name }).toEqual({
        count: 500,
        last: 's499',
      });
    });
  });

  describe('repositoryLink', () => {
    it('finds the link on another site whose path is the source, without a trailing slash or .git', () => {
      // Arrange
      const html = `
      <a href="/team/skills">same site</a>
      <a href="mailto:team/skills">mail</a>
      <a href="https://git.example/other/repo">other repo</a>
      <a href="https://git.example/Team/Skills.git/">repo</a>`;

      // Act
      const link = models.registryPage.repositoryLink(
        html,
        `${PAGE}team/skills/frontend-design`,
        'team/skills',
      );

      // Assert
      expect(link).toBe('https://git.example/Team/Skills.git');
    });

    it('is undefined when the page links to no repository for the source', () => {
      // Act
      const link = models.registryPage.repositoryLink(
        '<a href="https://git.example/x/y">',
        PAGE,
        'team/skills',
      );

      // Assert
      expect(link).toBeUndefined();
    });
  });
});
