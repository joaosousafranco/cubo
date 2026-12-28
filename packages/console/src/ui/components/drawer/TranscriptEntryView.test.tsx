import type { ToolKind } from '@cubo/contract/kernel/AgentActivity';
import type { TranscriptEntry } from '@cubo/contract/kernel/Transcript';
import { act, screen, within } from '@testing-library/react';

import { anAgentEntry, NOW } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import i18n from '../../i18n/i18n';
import { TranscriptEntryView } from './TranscriptEntryView';

type ToolEntry = Extract<TranscriptEntry, { kind: 'tool' }>;

function aToolEntry(overrides: Partial<ToolEntry> = {}): ToolEntry {
  return {
    kind: 'tool',
    id: 'tool-1',
    title: 'Read Vat.ts',
    toolKind: 'read',
    status: 'completed',
    diffs: [],
    locations: [],
    at: NOW,
    ...overrides,
  };
}

const render = (entry: TranscriptEntry) => renderWithOffice(<TranscriptEntryView entry={entry} />);

describe('TranscriptEntryView', () => {
  it('shows what the reader wrote', () => {
    // Act
    render({ kind: 'user', id: 'entry-1', text: 'Fix it\nplease', at: NOW });

    // Assert
    expect(screen.getByText(/Fix it/)).toHaveTextContent('Fix it please');
  });

  it('marks a message that did not come from the person’s console, in English and in Portuguese', async () => {
    // Act
    const { unmount } = render({ kind: 'unpaired', id: 'entry-1', at: NOW });
    const english = screen.getByText('A message here did not come from your console');
    unmount();
    await act(() => i18n.changeLanguage('pt-PT'));
    render({ kind: 'unpaired', id: 'entry-1', at: NOW });
    const portuguese = screen.getByText('Uma mensagem aqui não veio da sua consola');
    await act(() => i18n.changeLanguage('en'));

    // Assert
    expect([english !== null, portuguese !== null]).toEqual([true, true]);
  });

  it('marks a repeat’s scheduled run, with what it asked', () => {
    // Act
    render({ kind: 'user', id: 'entry-1', text: '[Scheduled run 3] Check the inbox', at: NOW });

    // Assert
    expect([
      screen.getByText('Scheduled round 3').textContent,
      screen.getByText('Check the inbox').textContent,
    ]).toEqual(['Scheduled round 3', 'Check the inbox']);
  });

  it('marks an event round with its instruction, and keeps the event data out of the marker', () => {
    // Act
    render({
      kind: 'user',
      id: 'entry-1',
      text: '[Event run 2] Triage it\n\n<<<EVENT DATA n1>>>\nhidden\n<<<END EVENT DATA n1>>>',
      at: NOW,
    });

    // Assert
    expect([
      screen.getByText('Event round 2').textContent,
      screen.getByText('Triage it').textContent,
      screen.queryByText(/hidden/),
    ]).toEqual(['Event round 2', 'Triage it', null]);
  });

  it('shows a colleague’s brief and report as cards, and a report without a reply', () => {
    // Act
    render({
      kind: 'user',
      id: 'b',
      text: 'Test it\n\nA sub-task from Rui (Software Engineer), part of the task "Fix VAT". When you finish…',
      from: { kind: 'brief', name: 'Rui (Software Engineer)' },
      at: NOW,
    });
    render({
      kind: 'user',
      id: 'r',
      text: 'Ana (Tester) ended the sub-task "Test it" without a reply.',
      from: { kind: 'report', name: 'Ana (Tester)' },
      at: NOW,
    });

    // Assert
    const [brief, report] = screen.getAllByRole('article');
    expect({ brief: brief?.textContent, report: report?.textContent }).toEqual({
      brief: 'Brief from Rui (Software Engineer)Test it',
      report: 'Report from Ana (Tester)Ended without a reply',
    });
  });

  it('shows a nudge from the office as the office’s note, not as the user’s message', () => {
    // Act
    render({
      kind: 'user',
      id: 'o',
      text: 'You did this turn alone and gave nothing out.',
      from: { kind: 'office' },
      at: NOW,
    });

    // Assert
    expect(screen.getByRole('complementary').textContent).toBe(
      'From the officeYou did this turn alone and gave nothing out.',
    );
  });

  it.each([
    [
      { reason: 'between-turns', before: 352_000, after: 41_000 },
      'Cubo compacted the context: 352K → 41K',
    ],
    [
      { reason: 'mid-turn', before: 352_000, after: 41_000 },
      'Cubo compacted the context: 352K → 41K, then asked the agent to continue',
    ],
    [{ reason: 'between-turns', before: 352_000 }, 'Cubo compacted the context'],
    [
      { reason: 'mid-turn', before: 352_000 },
      'Cubo compacted the context, then asked the agent to continue',
    ],
    [
      { reason: 'between-turns', before: 352_000, after: 352_000, failed: true },
      'Cubo tried to compact the context, but it did not get smaller',
    ],
    [
      { reason: 'mid-turn', before: 352_000, failed: true },
      'Cubo tried to compact the context, but the agent did not finish the compaction',
    ],
  ] as const)('shows the office’s compaction as Cubo’s own line: %o', (record, text) => {
    // Act
    const { container } = render({ kind: 'compaction', id: 'c', at: NOW, ...record });

    // Assert
    expect({
      text: container.textContent,
      office: container.querySelector('[data-office-entry]') !== null,
    }).toEqual({
      text,
      office: true,
    });
  });

  it('folds the agent thinking away', () => {
    // Act
    render({ kind: 'thought', id: 'entry-1', text: 'Maybe the rounding mode.', at: NOW });

    // Assert
    expect(screen.getByText('Thinking').closest('details')).toHaveTextContent(
      'ThinkingMaybe the rounding mode.',
    );
  });

  describe('tool calls', () => {
    it('shows a tool call without details as a single line', () => {
      // Act
      const { container } = render(aToolEntry());

      // Assert
      expect({ details: container.querySelector('details'), text: container.textContent }).toEqual({
        details: null,
        text: 'Read Vat.tsDone',
      });
    });

    it.each<[ToolKind]>([
      ['read'],
      ['search'],
      ['edit'],
      ['delete'],
      ['move'],
      ['execute'],
      ['think'],
      ['fetch'],
      ['switch_mode'],
      ['other'],
    ])('draws a %s tool call with an icon', (toolKind) => {
      // Act
      const { container } = render(aToolEntry({ toolKind }));

      // Assert
      expect(container.querySelector('svg')).toBeInTheDocument();
    });

    it.each([
      ['pending', 'Pending'],
      ['in_progress', 'Running'],
      ['failed', 'Failed'],
    ] as const)('names the %s status', (status, label) => {
      // Act
      render(aToolEntry({ status }));

      // Assert
      expect(screen.getByText(label)).toBeInTheDocument();
    });

    it('unfolds the output and the places it touched', () => {
      // Act
      const { container } = render(
        aToolEntry({
          toolKind: 'execute',
          title: 'npm test',
          output: '3 passed',
          locations: ['src/a.ts', 'src/b.ts'],
        }),
      );

      // Assert
      expect({
        summary: container.querySelector('summary')?.textContent,
        locations: screen.getByText('src/a.ts, src/b.ts').tagName,
        output: screen.getByText('3 passed').tagName,
      }).toEqual({ summary: 'npm testDone', locations: 'P', output: 'PRE' });
    });

    it('shows the lines each edit changed', () => {
      // Act
      render(
        aToolEntry({
          toolKind: 'edit',
          title: 'Edit Vat.ts',
          diffs: [
            {
              path: 'src/Vat.ts',
              oldText: 'const a = 1;\nconst b = 2;',
              newText: 'const a = 1;\nconst b = 3;',
            },
            { path: 'src/New.ts', newText: 'export {};' },
          ],
        }),
      );

      // Assert
      const figures = screen.getAllByRole('figure');
      expect(
        figures.map((figure) => ({
          path: within(figure).getByText(/src\//).textContent,
          lines: [...figure.querySelectorAll('[data-diff]')].map((line) => [
            line.getAttribute('data-diff'),
            line.textContent,
          ]),
        })),
      ).toEqual([
        {
          path: 'src/Vat.ts',
          lines: [
            ['same', '  const a = 1;'],
            ['removed', '- const b = 2;'],
            ['added', '+ const b = 3;'],
          ],
        },
        { path: 'src/New.ts', lines: [['added', '+ export {};']] },
      ]);
    });
  });

  it('shows what a message carried, each with its label', () => {
    // Act
    render({
      kind: 'user',
      id: 'entry-1',
      text: 'See {image 1}',
      at: NOW,
      attachments: [
        { name: 'shot.png', kind: 'image' },
        { name: 'log.txt', kind: 'file' },
        { name: 'b.png', kind: 'image' },
      ],
    });

    // Assert
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      '{image 1}shot.png',
      '{file 1}log.txt',
      '{image 2}b.png',
    ]);
  });

  describe('notices', () => {
    it.each([
      ['office:interrupted', 'Cubo stopped while this task was running. Restart it to continue.'],
      [
        'office:kept-message-dropped',
        'A message held back earlier went with a turn that failed and will not be sent again. Send it again if you still need it.',
      ],
      ['office:turn-interrupted', 'Interrupted. The task waits for your next message.'],
      [
        'office:workshop-write-refused',
        'Cubo refused a change the agent asked for: a workshop only lets it write a file that Cubo can see is in the workshop’s own folder.',
      ],
      [
        'office:workshop-write-refused-size',
        'Cubo refused a change the agent asked for: it was too large for Cubo to read in full.',
      ],
      [
        'office:packet-failed',
        'Cubo could not get this work ready for review after it restarted. Send the task a message to carry on.',
      ],
      [
        'office:turn-stalled',
        'Nothing came from the agent for 10 minutes, with nothing running. Cubo ended the turn and asked it to carry on.',
      ],
      [
        'office:turn-stalled-stopped',
        'The agent went silent again and again, so Cubo stopped the task. Restart it, or tell the agent what to do next.',
      ],
      [
        'office:mode-set-back',
        'The agent changed its own mode, so the office set it back to the mode that asks first.',
      ],
      [
        'office:mode-not-kept',
        'The agent could not be kept in the mode that asks first, so Cubo stopped it. Restart the task, or tell the agent what to do next.',
      ],
      [
        'office:no-asking-mode',
        'The agent changed its own mode, but this harness has no mode that asks first, so Cubo cannot set it back. It carries on.',
      ],
      [
        'office:session-not-resumed',
        'The agent could not resume its previous session, so it starts fresh with the task again.',
      ],
      ['The agent said something odd.', 'The agent said something odd.'],
      [
        'office:access-in-place',
        'Cubo may not read some files of the floor’s folder: this task works in it directly, alongside the others.',
      ],
      [
        'office:left-out\nprivate.txt',
        'Left out of this task’s copy, because Cubo may not read it: private.txt. It stays in the floor as it is.',
      ],
      [
        'office:left-out\nprivate.txt\nkeys',
        'Left out of this task’s copy, because Cubo may not read them: private.txt, keys. They stay in the floor as they are.',
      ],
      ['office:left-out', 'office:left-out'],
      [
        'office:access-cancelled',
        'You stopped this task: Cubo may not use its folder. Restart it once your account has the access back.',
      ],
      [
        'office:worktree-in-place',
        'Cubo may not make this task’s own folder beside the floor’s: this task works in the floor’s folder directly, alongside the others.',
      ],
    ])('explains the notice %s', (text, shown) => {
      // Act
      render({ kind: 'notice', id: 'entry-1', severity: 'warning', text, at: NOW });

      // Assert
      expect(screen.getByText(shown)).toBeInTheDocument();
    });

    it.each([
      ['info', 'text-muted-foreground'],
      ['warning', 'text-muted-foreground'],
      ['error', 'text-destructive'],
    ] as const)('marks an %s notice', (severity, className) => {
      // Act
      render({ kind: 'notice', id: 'entry-1', severity, text: 'Heads up', at: NOW });

      // Assert
      expect(screen.getByText('Heads up')).toHaveClass(className);
    });
  });

  describe('permissions', () => {
    it('shows how a question was answered', () => {
      // Act
      render({
        kind: 'permission',
        id: 'entry-1',
        title: 'Run the tests',
        outcome: 'allowed',
        optionName: 'Always',
        at: NOW,
      });

      // Assert
      expect(screen.getByText(/Allowed/)).toHaveTextContent('Allowed · The agent calls it: Always');
    });

    it('says when the floor director answered for you', () => {
      // Act
      render({
        kind: 'permission',
        id: 'entry-1',
        title: 'Which rounding?',
        outcome: 'allowed',
        optionName: 'Per invoice',
        question: true,
        answeredBy: 'Marta',
        at: NOW,
      });

      // Assert
      expect(screen.getByText(/Allowed/)).toHaveTextContent(
        'Allowed · Per invoice · answered by Marta, the floor director',
      );
    });

    it.each([
      { language: 'en', says: 'Allowed · Per invoice · answered by Marta, the floor director' },
      {
        language: 'pt-PT',
        says: 'Permitido · Per invoice · respondido por Marta, diretor do piso',
      },
    ])(
      'reads an old answer by the floor director as a question’s ($language)',
      async ({ language, says }) => {
        // Arrange
        await act(() => i18n.changeLanguage(language));

        // Act
        render({
          kind: 'permission',
          id: 'e',
          title: 'Which rounding?',
          outcome: 'allowed',
          optionName: 'Per invoice',
          answeredBy: 'Marta',
          at: NOW,
        });
        const line = screen.getByText(/^(Allowed|Permitido)/).textContent;
        await act(() => i18n.changeLanguage('en'));

        // Assert
        expect(line).toBe(says);
      },
    );

    it.each([
      ['allowed', 'Reject', 'Allowed · The agent calls it: Reject'],
      ['allowed', ' allow ', 'Allowed'],
      ['denied', 'Reject', 'Denied'],
      ['denied', 'Allow', 'Denied · The agent calls it: Allow'],
      ['auto-allowed', 'Yes\u202E', 'Allowed by the run mode · The agent calls it: Yes\\u202e'],
      ['auto-allowed', '  ', 'Allowed by the run mode'],
    ] as const)(
      'says what was decided in the office’s words, and marks the agent’s (%s, %j)',
      (outcome, optionName, expected) => {
        // Act
        render({ kind: 'permission', id: 'e', title: 'Run', outcome, optionName, at: NOW });

        // Assert
        expect(screen.getByText(/^(Allowed|Denied)/).textContent).toBe(expected);
      },
    );

    it('says it in Portuguese', async () => {
      // Arrange
      await act(() => i18n.changeLanguage('pt-PT'));

      // Act
      render({
        kind: 'permission',
        id: 'e',
        title: 'Run',
        outcome: 'allowed',
        optionName: 'Reject',
        at: NOW,
      });
      const line = screen.getByText(/^Permitido/).textContent;
      await act(() => i18n.changeLanguage('en'));

      // Assert
      expect(line).toBe('Permitido · O agente chama-lhe: Reject');
    });

    it('marks line breaks and writes hidden characters out in a decided line and a tool’s line', () => {
      // Act
      render({
        kind: 'permission',
        id: 'e',
        title: 'cd app\nls x\u202E',
        outcome: 'allowed',
        at: NOW,
      });
      render(aToolEntry({ title: 'cat a\n\u200Bcat b' }));

      // Assert
      expect([
        screen.getByText(/cd app/).textContent,
        screen.getByText(/cat a/).textContent,
      ]).toEqual(['cd app ⏎ ls x\\u202e', 'cat a ⏎ \\u200bcat b']);
    });

    it('shows an answer that named no option', () => {
      // Act
      render({
        kind: 'permission',
        id: 'entry-1',
        title: 'Run the tests',
        outcome: 'auto-allowed',
        at: NOW,
      });

      // Assert
      expect(screen.getByText(/Allowed/)).toHaveTextContent(/^Allowed by the run mode$/);
    });
  });
});

describe('Markdown', () => {
  it('shows web links with their address, to open in the floor browser', () => {
    // Act
    render(anAgentEntry('entry-1', 'See [the docs](https://example.com).'));

    // Assert
    const link = screen.getByRole('link', { name: 'the docs' });
    expect([
      link.getAttribute('href'),
      link.getAttribute('target'),
      link.getAttribute('rel'),
    ]).toEqual(['https://example.com/', '_blank', 'noreferrer']);
  });

  it('styles inline code and keeps the language of code blocks', () => {
    // Act
    const { container } = render(
      anAgentEntry('entry-1', 'Call `round()`.\n\n```ts\nround(1.005);\n```'),
    );

    // Assert
    expect(
      [...container.querySelectorAll('code')].map((code) => [
        code.textContent,
        code.className,
        code.parentElement?.tagName,
      ]),
    ).toEqual([
      ['round()', 'rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]', 'P'],
      ['round(1.005);\n', 'language-ts', 'PRE'],
    ]);
  });

  it('shows lists and tables', () => {
    // Act
    render(anAgentEntry('entry-1', '- one\n- two\n\n1. first\n\n| a | b |\n| - | - |\n| 1 | 2 |'));

    // Assert
    expect({
      lists: screen.getAllByRole('list').map((list) => [list.tagName, list.className]),
      cells: screen.getAllByRole('cell').map((cell) => cell.textContent),
    }).toEqual({
      lists: [
        ['UL', 'list-disc pl-5'],
        ['OL', 'list-decimal pl-5'],
      ],
      cells: ['1', '2'],
    });
  });

  it('keeps headings below the drawer headings', () => {
    // Act
    render(anAgentEntry('entry-1', '# One\n\n## Two\n\n### Three'));

    // Assert
    expect(
      screen.getAllByRole('heading', { level: 4 }).map((heading) => heading.textContent),
    ).toEqual(['One', 'Two', 'Three']);
  });

  it('never renders raw HTML', () => {
    // Act
    const { container } = render(anAgentEntry('entry-1', 'Hi <img src="x" onerror="alert(1)">'));

    // Assert
    expect(container.querySelector('img')).not.toBeInTheDocument();
  });
});
