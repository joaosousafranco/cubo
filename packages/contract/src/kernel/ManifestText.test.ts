import { ManifestText } from './ManifestText';

describe('ManifestText', () => {
  const manifestText = new ManifestText();

  describe('manifestOf', () => {
    it('writes every field it has as frontmatter, then the persona', () => {
      // Act
      const text = manifestText.manifestOf({
        title: 'Code: reviewer',
        description: 'Reviews a change.',
        instructions: '  Read the diff.\n',
        harnessId: 'claude-code',
        defaultRunMode: 'plan',
        model: 'strong',
        effort: 'high',
        tools: ['browser', 'web'],
        skills: ['review', 'plan'],
        recurrent: true,
        mayWrite: false,
        mayRun: false,
      });

      // Assert
      expect(text).toBe(
        [
          '---',
          'title: "Code: reviewer"',
          'description: Reviews a change.',
          'harness: claude-code',
          'run-mode: plan',
          'model: strong',
          'effort: high',
          'skills: review, plan',
          'tools: browser, web',
          'may-write: false',
          'may-run: false',
          'recurrent: true',
          '---',
          '',
          'Read the diff.',
          '',
        ].join('\n'),
      );
    });

    it('leaves out what is the default, and says when a type has no office tools', () => {
      // Act
      const text = manifestText.manifestOf({
        title: 'Software Engineer',
        description: '',
        instructions: '',
        harnessId: 'claude-code',
        defaultRunMode: 'manual',
        tools: [],
        skills: [],
      });

      // Assert
      expect(text).toBe(
        [
          '---',
          'title: Software Engineer',
          'harness: claude-code',
          'run-mode: manual',
          'tools: none',
          '---',
          '',
          '',
          '',
        ].join('\n'),
      );
    });

    it('writes no harness line for a type on any harness', () => {
      // Act
      const text = manifestText.manifestOf({
        title: 'Analyst',
        description: '',
        instructions: 'Count.',
        defaultRunMode: 'plan',
      });

      // Assert
      expect(text).toBe(
        ['---', 'title: Analyst', 'run-mode: plan', '---', '', 'Count.', ''].join('\n'),
      );
    });
  });
});
