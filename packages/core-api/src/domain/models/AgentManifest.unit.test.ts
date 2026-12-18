import { TestModels } from '../../../test/TestModels';
import { InvalidAgentTypeFailure } from './InvalidAgentTypeFailure';

const models = new TestModels();

const manifest = (...front: string[]) => ['---', ...front, '---', '', 'Be careful.'].join('\n');

describe('AgentManifest', () => {
  describe('parseAgentManifest', () => {
    it('reads back what manifestOf wrote', () => {
      // Arrange
      const type = {
        title: 'Code: reviewer',
        description: 'Reviews a change.',
        instructions: 'Read the diff.\n\nSay what is wrong.',
        harnessId: 'claude-code',
        defaultRunMode: 'plan',
        model: 'strong',
        effort: 'high',
        tools: ['browser', 'web'],
        skills: ['review', 'plan'],
        recurrent: true,
        mayWrite: false,
        mayRun: false,
      } as const;

      // Act
      const [input] = models.agentManifest.parseAgentManifest(
        `﻿${models.manifestText.manifestOf(type).replace(/\n/g, '\r\n')}`,
      );

      // Assert
      expect(input).toEqual(type);
    });

    it('gives every field left out its default (no harness: any), and reads tools: none as no tools', () => {
      // Act
      const [input] = models.agentManifest.parseAgentManifest(
        manifest('run-mode: yolo', 'tools: none'),
      );

      // Assert
      expect(input).toEqual({
        title: '',
        description: '',
        instructions: 'Be careful.',
        defaultRunMode: 'yolo',
        model: '',
        effort: '',
        skills: [],
        tools: [],
        mayWrite: true,
        mayRun: true,
        recurrent: false,
      });
    });

    it.each([
      ['no frontmatter', 'Be careful.', 'frontmatter'],
      ['an unclosed frontmatter', '---\nrun-mode: plan', 'frontmatter'],
      ['an unknown field', manifest('run-mode: plan', 'colour: red'), 'no field called colour'],
      ['a run mode it does not know', manifest('run-mode: fast'), 'run-mode is one of'],
      ['no run mode', manifest('title: Reviewer'), 'run-mode is one of'],
      ['a tool it does not know', manifest('run-mode: plan', 'tools: web, laser'), '“laser”'],
      [
        'a flag that is not true or false',
        manifest('run-mode: plan', 'may-run: maybe'),
        'may-run is true or false',
      ],
      [
        'too much text',
        manifest('run-mode: plan', `description: ${'x'.repeat(40_000)}`),
        'at most',
      ],
    ])('refuses %s', (_case, text, reason) => {
      // Act
      const [, failure] = models.agentManifest.parseAgentManifest(text);

      // Assert
      expect(failure).toBeInstanceOf(InvalidAgentTypeFailure);
      expect(failure?.reason).toContain(reason);
    });
  });
});
