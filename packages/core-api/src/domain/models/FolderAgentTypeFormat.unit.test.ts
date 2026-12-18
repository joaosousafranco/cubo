import { TestModels } from '../../../test/TestModels';

const models = new TestModels();

describe('FolderAgentTypeFormat', () => {
  describe('agentTypeToMarkdown', () => {
    it('writes the id, the description and the instructions a harness reads', () => {
      // Act
      const text = models.folderAgentTypeFormat.agentTypeToMarkdown({
        id: 'code-reviewer',
        title: 'Code Reviewer',
        description: 'Reviews a change.',
        instructions: 'Read the diff.',
      });

      // Assert
      expect(text).toBe(
        '---\nname: code-reviewer\ndescription: Reviews a change.\n---\n\nRead the diff.\n',
      );
    });

    it('falls back to the title when there is no description, and leaves out an empty body', () => {
      // Act
      const text = models.folderAgentTypeFormat.agentTypeToMarkdown({
        id: 'qa',
        title: 'QA',
        description: '  ',
        instructions: '  ',
      });

      // Assert
      expect(text).toBe('---\nname: qa\ndescription: QA\n---\n');
    });

    it('keeps the description to one line so the frontmatter stays valid', () => {
      // Act
      const text = models.folderAgentTypeFormat.agentTypeToMarkdown({
        id: 'qa',
        title: 'QA',
        description: 'Checks\nthe   work',
        instructions: 'Go.',
      });

      // Assert
      expect(text).toBe('---\nname: qa\ndescription: Checks the work\n---\n\nGo.\n');
    });
  });

  describe('folderAgentTypeFrom', () => {
    it('reads an agent file’s name, description, model and instructions', () => {
      // Act
      const agent = models.folderAgentTypeFormat.folderAgentTypeFrom(
        '﻿---\r\nname: code-reviewer\r\ndescription: Reviews a change.\r\nmodel: opus\r\n---\r\nRead the diff.\r\n',
        '.claude/agents/code-reviewer.md',
      );

      // Assert
      expect(agent).toEqual({
        id: 'code-reviewer',
        description: 'Reviews a change.',
        model: 'opus',
        instructions: 'Read the diff.',
        path: '.claude/agents/code-reviewer.md',
      });
    });

    it('leaves out the model when it names none', () => {
      // Act
      const agent = models.folderAgentTypeFormat.folderAgentTypeFrom(
        '---\nname: tester\ndescription: Tests.\n---\n',
        'a.md',
      );

      // Assert
      expect(agent).toEqual({
        id: 'tester',
        description: 'Tests.',
        instructions: '',
        path: 'a.md',
      });
    });

    it.each([
      ['no frontmatter', 'Just text'],
      ['an unclosed frontmatter', '---\nname: x\n'],
      ['no name', '---\ndescription: Tests.\n---\n'],
      ['a name that is not one', '---\nname: two words\ndescription: Tests.\n---\n'],
      ['no description', '---\nname: tester\n---\n'],
    ])('refuses %s', (_, text) => {
      // Act
      const agent = models.folderAgentTypeFormat.folderAgentTypeFrom(text, 'a.md');

      // Assert
      expect(agent).toBeUndefined();
    });
  });
});
