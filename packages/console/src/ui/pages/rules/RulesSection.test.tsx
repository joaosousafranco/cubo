import type { ActingView, OfficeSnapshot, RuleView } from '@cubo/contract/contract/OfficeSnapshot';
import { PRESET_LEVELS } from '@cubo/contract/kernel/Autonomy';
import { TaskStates } from '@cubo/contract/kernel/TaskStates';
import { Fail } from '@jsfsi-core/ts-crossplatform';
import { act as reactAct, screen, waitFor, within } from '@testing-library/react';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aFloor, anAgentType, aPerson, aSnapshot, aTask } from '../../../../test/fixtures';
import { locationSpy, renderWithOffice } from '../../../../test/renderWithOffice';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import i18n from '../../i18n/i18n';
import { RulesSection } from './RulesSection';

const AT = '2026-12-12T10:00:00.000Z';

function aRule(overrides: Partial<RuleView> = {}): RuleView {
  return {
    id: 'r1',
    kind: 'instruction',
    title: 'Tests first',
    text: 'Write the test first.',
    builtIn: false,
    createdAt: AT,
    ...overrides,
  };
}

const BUILT_IN_LIMIT = aRule({
  id: 'builtin:force-push',
  kind: 'limit',
  limitOn: 'command',
  title: 'Never force-push',
  text: 'git push*--force',
  builtIn: true,
});
const BUILT_IN_NOTE = aRule({
  id: 'builtin:parallelize',
  title: 'Parallelize',
  text: 'Fixed text.',
  builtIn: true,
  off: true,
});

function renderSection(
  overrides: Partial<OfficeSnapshot> = {},
  route = '/library?tab=rules',
  client = new FakeOfficeClient(),
) {
  const snapshot = aSnapshot(overrides);
  const floor = new OfficeSelectors(new TaskStates()).floorById(snapshot, 'floor-1') ?? aFloor();
  return renderWithOffice(<RulesSection floor={floor} />, {
    client,
    snapshot,
    route,
    path: '/library',
  });
}

const sent = (client: FakeOfficeClient) =>
  client.commands.map((command) => [command.name, command.input]);

describe('RulesSection', () => {
  describe('rules', () => {
    it('scrolls to the section a link asks for, such as the checks', () => {
      // Arrange
      const scrolled: Element[] = [];
      const scrollIntoView = vi.fn(function (this: Element) {
        scrolled.push(this);
      });
      Object.defineProperty(Element.prototype, 'scrollIntoView', {
        value: scrollIntoView,
        configurable: true,
      });

      // Act
      renderSection({}, '/library?tab=rules&section=check');

      // Assert
      expect(scrolled.map((element) => element.getAttribute('aria-labelledby'))).toEqual([
        'rules-check',
      ]);
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    });

    it('shows a rule’s text of several lines as lines', () => {
      // Act
      renderSection({
        rules: [aRule({ id: 'two', kind: 'check', suggested: false, text: 'npm ci\nnpm test' })],
      });

      // Assert
      const text = screen.getByText(/npm ci/);
      expect({ text: text.textContent, classes: text.className.split(' ') }).toEqual({
        text: 'npm ci\nnpm test',
        classes: expect.arrayContaining(['whitespace-pre-wrap']),
      });
    });

    it('shows the rules that reach the floor in five kinds, built-in ones in your language', () => {
      // Act
      renderSection({
        rules: [
          BUILT_IN_LIMIT,
          BUILT_IN_NOTE,
          aRule({
            id: 'path',
            kind: 'limit',
            limitOn: 'path',
            title: 'Secrets',
            text: '.env*',
            floorId: 'floor-1',
          }),
          aRule({
            id: 'build',
            kind: 'check',
            title: 'Build',
            text: 'npm run build',
            agentTypeId: 'software-engineer',
          }),
          aRule({
            id: 'gone',
            kind: 'check',
            title: 'Lint',
            text: 'npm run lint',
            agentTypeId: 'gone',
          }),
          aRule({ proposedBy: { name: 'Rita' } }),
          aRule({ id: 'elsewhere', floorId: 'floor-2', title: 'Elsewhere' }),
          aRule({
            id: 'tests',
            kind: 'allow',
            byTitle: true,
            title: 'Allow: npm test',
            text: 'npm test',
            floorId: 'floor-1',
          }),
        ],
      });

      // Assert
      const sections = screen.getAllByRole('region');
      expect({
        sections: sections.map((section) => [
          within(section).getByRole('heading', { level: 2 }).textContent,
          within(section)
            .queryAllByRole('heading', { level: 3 })
            .map((heading) => heading.textContent),
        ]),
        command: screen.getByText('git push*--force').closest('p')?.textContent,
        path: screen.getByText('.env*').closest('p')?.textContent,
        check: screen.getByText('npm run build').closest('p')?.textContent,
        allowed: screen.getByText('npm test').closest('p')?.textContent,
        builtInText:
          screen.getByText(/When part of the task fits another agent type better/) !== null,
        scope: within(screen.getByText('Build').closest('li')!)
          .getAllByText(/./)
          .map((node) => node.textContent)
          .slice(-3),
        unknownType: within(screen.getByText('Lint').closest('li')!).getByText('gone') !== null,
        proposer:
          within(screen.getByText('Tests first').closest('li')!).getByText('Proposed by Rita') !==
          null,
        builtInEdit: within(screen.getByText('Never force-push').closest('li')!).queryByRole(
          'button',
          {
            name: /Edit/,
          },
        ),
        off: screen
          .getByRole('switch', { name: 'Parallelize with specialised colleagues is on' })
          .getAttribute('aria-checked'),
      }).toEqual({
        sections: [
          ['Rules in your own words', []],
          ['Limits · enforced', ['Never force-push', 'Secrets']],
          ['Checks · gate a step', ['Build', 'Lint']],
          [
            'Instructions · guide the work',
            ['Parallelize with specialised colleagues', 'Tests first'],
          ],
          ['Allowed · always on this floor', ['Allow: npm test']],
        ],
        command: 'No commands matching git push*--force',
        path: 'No edits to .env*',
        check: 'Must pass npm run build',
        allowed: 'Any request with exactly this title goes ahead without asking: npm test',
        builtInText: true,
        scope: ['Every floor', 'Software Engineer', 'Added by you'],
        unknownType: true,
        proposer: true,
        builtInEdit: null,
        off: 'false',
      });
    });

    it('reads each pattern of the install and sudo limits under one title, in your language', () => {
      // Arrange
      const limit = (id: string, text: string) =>
        aRule({
          id,
          kind: 'limit',
          limitOn: 'command',
          title: 'Stored title',
          text,
          builtIn: true,
        });

      // Act
      renderSection({
        rules: [
          limit('builtin:install-brew-install', 'brew install'),
          limit('builtin:install-winget', 'winget install'),
          limit('builtin:no-sudo', 'sudo'),
          limit('builtin:no-sudo-doas', 'doas'),
        ],
      });

      // Assert
      expect({
        titles: screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent),
        patterns: ['brew install', 'winget install', 'sudo', 'doas'].map(
          (pattern) => screen.getByText(pattern).closest('p')?.textContent,
        ),
      }).toEqual({
        titles: [
          'Install tools through a proposal',
          'Install tools through a proposal',
          'No sudo',
          'No sudo',
        ],
        patterns: [
          'No commands matching brew install',
          'No commands matching winget install',
          'No commands matching sudo',
          'No commands matching doas',
        ],
      });
    });

    it('writes a guard rail with an agent', async () => {
      // Arrange
      const { user } = renderSection();

      // Act
      await user.click(screen.getByRole('button', { name: 'Write with an agent' }));

      // Assert
      expect(
        await screen.findByRole('dialog', { name: 'New guard rail with an agent' }),
      ).toBeInTheDocument();
    });

    it('says when a kind has no rules yet', () => {
      // Act
      renderSection({ rules: [] });

      // Assert
      expect(screen.getAllByText('None yet.')).toHaveLength(4);
    });

    it('adds a limit on commands for this floor, and a check for every floor and one agent type', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      const { user } = renderSection({ rules: [] }, undefined, client);

      // Act
      await user.click(screen.getByRole('button', { name: 'Add limit' }));
      const limit = screen.getByRole('form', { name: 'Add limit' });
      expect(within(limit).getByLabelText('Pattern').getAttribute('placeholder')).toMatch(
        /\*\* any folders/,
      );
      await user.click(within(limit).getByRole('radio', { name: 'Commands' }));
      await user.click(within(limit).getByRole('radio', { name: 'Commands' }));
      await user.click(within(limit).getByRole('radio', { name: 'Edits to paths' }));
      await user.click(within(limit).getByRole('radio', { name: 'Commands' }));
      await user.type(within(limit).getByLabelText('Title'), 'No wipes');
      await user.type(within(limit).getByLabelText('Pattern'), 'rm -rf');
      await user.click(within(limit).getByRole('button', { name: 'Save rule' }));
      await user.click(screen.getByRole('button', { name: 'Add check' }));
      const check = screen.getByRole('form', { name: 'Add check' });
      await user.type(within(check).getByLabelText('Title'), 'Build');
      await user.type(within(check).getByLabelText('Command'), 'npm run build');
      await user.selectOptions(within(check).getByLabelText('Floor'), 'every');
      await user.selectOptions(within(check).getByLabelText('Agent type'), 'software-engineer');
      await user.click(within(check).getByRole('button', { name: 'Save rule' }));

      // Assert
      expect({
        sent: sent(client),
        open: screen.queryByRole('form', { name: /^Add (limit|check|instruction)$/ }),
      }).toEqual({
        sent: [
          [
            'rules.add',
            {
              kind: 'limit',
              title: 'No wipes',
              text: 'rm -rf',
              limitOn: 'command',
              floorId: 'floor-1',
            },
          ],
          [
            'rules.add',
            {
              kind: 'check',
              title: 'Build',
              text: 'npm run build',
              agentTypeId: 'software-engineer',
            },
          ],
        ],
        open: null,
      });
    });

    const EXACT = aRule({
      id: 'exact',
      kind: 'exact',
      title: 'Allow: npm test',
      text: 'Allow: npm test',
      floorId: 'floor-1',
    });
    const OLD = aRule({
      id: 'old',
      kind: 'allow',
      title: 'Allow: deploy',
      text: 'deploy',
      floorId: 'floor-1',
    });
    const itemOf = (title: string) =>
      within(screen.getByRole('heading', { name: title }).closest('li')!);

    it('says an “Always” rule covers that request alone, and lets it be switched off or removed, not rewritten', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      const { user } = renderSection({ rules: [EXACT] }, undefined, client);
      const item = itemOf('Allow: npm test');

      // Act
      await user.click(item.getByRole('switch'));
      await user.click(item.getByRole('button', { name: 'Remove Allow: npm test' }));

      // Assert
      expect({
        covers: item.getByText(/goes ahead without asking/).closest('p')?.textContent,
        edit: item.queryByRole('button', { name: /Edit/ }),
        sent: sent(client),
      }).toEqual({
        covers: 'This exact request goes ahead without asking. ',
        edit: null,
        sent: [
          ['rules.update', { ruleId: 'exact', off: true }],
          ['rules.remove', { ruleId: 'exact' }],
        ],
      });
    });

    it.each([
      ['en', /^Made .*\b26\b/],
      ['pt-PT', /^Criada em .*\b26\b/],
    ])(
      'says in %s when each “Always” rule was made, as two may share a title',
      async (language, made) => {
        // Arrange
        await reactAct(() => i18n.changeLanguage(language));

        // Act
        renderSection({
          rules: [
            { ...EXACT, createdAt: '2026-12-26T10:00:00.000Z' },
            { ...EXACT, id: 'later', createdAt: '2026-12-27T10:00:00.000Z' },
            { ...OLD, createdAt: '2026-12-28T10:00:00.000Z' },
          ],
        });

        // Assert
        const dates = screen.getAllByText(/^(Made|Criada em) /).map((date) => date.textContent);
        expect({ count: dates.length, different: new Set(dates).size }).toEqual({
          count: 2,
          different: 2,
        });
        expect(dates[0]).toMatch(made);
        await reactAct(() => i18n.changeLanguage('en'));
      },
    );

    it('marks a rule from before as needing confirming again, says how, and lets it be removed', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      const { user } = renderSection({ rules: [OLD] }, undefined, client);
      const item = itemOf('Allow: deploy');

      // Act
      await user.click(item.getByRole('button', { name: 'Remove Allow: deploy' }));

      // Assert
      expect({
        mark: item.getByText('Needs confirming again') !== null,
        how:
          item.getByText(
            'It no longer lets anything through: write the rule again, or press “Always on this floor” on the next card if it offers that. Then remove this one.',
          ) !== null,
        switch: item.queryByRole('switch'),
        edit: item.queryByRole('button', { name: /Edit/ }),
        sent: sent(client),
      }).toEqual({
        mark: true,
        how: true,
        switch: null,
        edit: null,
        sent: [['rules.remove', { ruleId: 'old' }]],
      });
    });

    it('says a rule you type covers any request with that title, and marks it as typed', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      const { user } = renderSection({ rules: [] }, undefined, client);
      await user.click(screen.getByRole('button', { name: 'Add allowed request' }));
      const form = screen.getByRole('form', { name: 'Add allowed request' });
      await user.type(within(form).getByLabelText('Title'), 'Tests');
      await user.type(within(form).getByLabelText('Request'), 'npm test');
      const said = within(form).getByText(
        'This covers any request with exactly this title, upper and lower case and spacing included, whatever it would run or change. Agents choose their own titles. It never starts a terminal command.',
      );

      // Act
      await user.click(within(form).getByRole('button', { name: 'Save rule' }));

      // Assert
      expect(said).not.toBeNull();
      expect(sent(client)).toEqual([
        [
          'rules.add',
          { kind: 'allow', title: 'Tests', text: 'npm test', byTitle: true, floorId: 'floor-1' },
        ],
      ]);
    });

    it('keeps the form open when the rule is refused, and closes it on cancel', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      client.commandResults['rules.add'] = Fail(
        new OfficeFailure({ name: 'InvalidRuleFailure', message: 'No.' }),
      );
      const { user } = renderSection({ rules: [] }, undefined, client);
      await user.click(screen.getByRole('button', { name: 'Add instruction' }));
      const form = screen.getByRole('form', { name: 'Add instruction' });
      await user.type(within(form).getByLabelText('Title'), 'Docs');
      await user.type(within(form).getByLabelText('Instruction'), 'Write docs.');

      // Act
      await user.click(within(form).getByRole('button', { name: 'Save rule' }));
      await waitFor(() =>
        expect(within(form).getByRole('button', { name: 'Save rule' })).toBeEnabled(),
      );
      const stillOpen = screen.queryByRole('form', { name: 'Add instruction' }) !== null;
      await user.click(within(form).getByRole('button', { name: 'Cancel' }));

      // Assert
      expect({
        stillOpen,
        open: screen.queryByRole('form', { name: /^Add (limit|check|instruction)$/ }),
      }).toEqual({
        stillOpen: true,
        open: null,
      });
    });

    it('edits a rule’s text and scope, switches one off and removes one', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      const { user } = renderSection(
        {
          rules: [
            BUILT_IN_LIMIT,
            aRule({
              id: 'path',
              kind: 'limit',
              limitOn: 'path',
              title: 'Secrets',
              text: '.env',
              floorId: 'floor-1',
              agentTypeId: 'software-engineer',
            }),
            aRule(),
          ],
        },
        undefined,
        client,
      );

      // Act
      await user.click(screen.getByRole('switch', { name: 'Never force-push is on' }));
      await user.click(screen.getByRole('button', { name: 'Edit Secrets' }));
      const form = screen.getByRole('form', { name: 'Edit Secrets' });
      expect(within(form).getByLabelText('Pattern').getAttribute('placeholder')).toMatch(
        /any folders/,
      );
      await user.clear(within(form).getByLabelText('Pattern'));
      await user.type(within(form).getByLabelText('Pattern'), '.env*');
      await user.selectOptions(within(form).getByLabelText('Floor'), 'every');
      await user.selectOptions(within(form).getByLabelText('Agent type'), '');
      await user.click(within(form).getByRole('button', { name: 'Save rule' }));
      await user.click(screen.getByRole('button', { name: 'Edit Tests first' }));
      const note = screen.getByRole('form', { name: 'Edit Tests first' });
      await user.selectOptions(within(note).getByLabelText('Floor'), 'this');
      await user.selectOptions(within(note).getByLabelText('Agent type'), 'software-engineer');
      await user.click(within(note).getByRole('button', { name: 'Save rule' }));
      await user.click(screen.getByRole('button', { name: 'Remove Tests first' }));

      // Assert
      expect(sent(client)).toEqual([
        ['rules.update', { ruleId: 'builtin:force-push', off: true }],
        [
          'rules.update',
          {
            ruleId: 'path',
            title: 'Secrets',
            text: '.env*',
            limitOn: 'path',
            floorId: null,
            agentTypeId: null,
          },
        ],
        [
          'rules.update',
          {
            ruleId: 'r1',
            title: 'Tests first',
            text: 'Write the test first.',
            floorId: 'floor-1',
            agentTypeId: 'software-engineer',
          },
        ],
        ['rules.remove', { ruleId: 'r1' }],
      ]);
    });

    it('lists proposed rules on top, to accept or dismiss, and counts them on the tab', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      const proposed = aRule({
        id: 'p1',
        title: 'Docs',
        suggested: true,
        floorId: 'floor-1',
        proposedBy: { name: 'Rita', taskId: 't' },
      });
      const { user } = renderSection(
        { rules: [proposed, aRule({ id: 'p2', title: 'Anon', suggested: true })] },
        undefined,
        client,
      );

      // Act
      await user.click(screen.getByRole('button', { name: 'Accept Docs' }));
      await user.click(screen.getByRole('button', { name: 'Dismiss Anon' }));

      // Assert
      expect({
        proposers: within(screen.getByRole('list', { name: 'Proposed rules' }))
          .getAllByText(/proposes a rule/)
          .map((node) => node.textContent),
        tab: screen.getByRole('radio', { name: /Rules/ }).textContent,
        sent: sent(client),
      }).toEqual({
        proposers: ['Rita proposes a rule', 'A colleague proposes a rule'],
        tab: 'Rules2',
        sent: [
          ['rules.accept', { ruleId: 'p1' }],
          ['rules.remove', { ruleId: 'p2' }],
        ],
      });
    });
  });

  describe('autonomy', () => {
    it('follows the office default until a preset is picked, and hides git rows on a folder floor', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      const { user } = renderSection({}, '/library?tab=rules&rules=autonomy', client);

      // Act
      await user.click(screen.getByRole('radio', { name: 'Balanced' }));
      await user.click(screen.getByRole('radio', { name: 'Careful' }));

      // Assert
      expect({
        note: screen.getByText(/follows the office’s default run mode \(Careful\)/) !== null,
        rows: within(screen.getByRole('list')).getAllByRole('listitem').length,
        commit: screen.queryByText('Commit and push its branch'),
        custom: screen.getByRole('radio', { name: 'Custom' }).hasAttribute('disabled'),
        sent: sent(client),
      }).toEqual({
        note: true,
        rows: 8,
        commit: null,
        custom: true,
        sent: [
          ['floors.setAutonomy', { floorId: 'floor-1', preset: 'balanced', planFirst: false }],
        ],
      });
    });

    it('sets a level for one kind of action as a custom dial, and the plan first switch', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      const levels = { ...PRESET_LEVELS.balanced, network: 'go' as const };
      const { user } = renderSection(
        { floors: [aFloor({ git: {}, autonomy: { preset: 'custom', levels, planFirst: false } })] },
        '/library?tab=rules&rules=autonomy',
        client,
      );

      // Act
      await user.click(
        within(screen.getByText('Commit and push its branch').closest('li')!).getByRole('radio', {
          name: 'Go ahead',
        }),
      );
      await user.click(
        within(screen.getByText('Commit and push its branch').closest('li')!).getByRole('radio', {
          name: 'Tell me',
        }),
      );
      await user.click(screen.getByRole('switch', { name: 'Show me the plan before starting' }));
      await user.click(screen.getByRole('radio', { name: 'Autopilot' }));

      // Assert
      expect({
        rows: within(screen.getByRole('list')).getAllByRole('listitem').length,
        note: screen.queryByText(/follows the office’s default/),
        gitNote: screen.queryByText(/show on git floors only/),
        sent: sent(client),
      }).toEqual({
        rows: 10,
        note: null,
        gitNote: null,
        sent: [
          [
            'floors.setAutonomy',
            {
              floorId: 'floor-1',
              preset: 'custom',
              levels: { ...levels, commit: 'go' },
              planFirst: false,
            },
          ],
          ['floors.setAutonomy', { floorId: 'floor-1', preset: 'custom', levels, planFirst: true }],
          ['floors.setAutonomy', { floorId: 'floor-1', preset: 'autopilot', planFirst: false }],
        ],
      });
    });
  });

  describe('acting as you', () => {
    const act: ActingView = {
      id: 'a1',
      floorId: 'floor-1',
      taskId: 'task-1',
      taskTitle: 'Fix the bug',
      staffId: 'staff-1',
      kind: 'commit',
      title: 'git commit -m fix',
      level: 'tell',
      at: AT,
    };

    it('lists what was done as you on the floor, and opens its task', async () => {
      // Arrange
      const { user } = renderSection(
        {
          staff: [aPerson()],
          agentTypes: [anAgentType()],
          tasks: [aTask({ id: 'task-1', staffId: 'staff-1', status: 'idle' })],
          acting: [
            act,
            {
              ...act,
              id: 'a2',
              taskId: 'gone',
              staffId: undefined,
              level: 'go',
              kind: 'pullRequest',
              title: 'gh pr create',
            },
            { ...act, id: 'a3', level: 'ask', kind: 'outside', title: 'Post' },
            { ...act, id: 'a4', floorId: 'floor-2', title: 'Elsewhere' },
          ],
        },
        '/library?tab=rules&rules=acting',
      );

      // Act
      await user.click(screen.getAllByRole('button', { name: 'Open “Fix the bug”' })[0]!);

      // Assert
      const rows = within(screen.getByRole('list', { name: 'Done as you' })).getAllByRole(
        'listitem',
      );
      expect({
        rows: rows.map((row) => [
          row.querySelector('.font-mono')?.textContent,
          within(row).getByText(/told you|went ahead|you allowed it/).textContent,
        ]),
        tab: screen.getByRole('radio', { name: /Acting as you/ }).textContent,
        location: locationSpy.current,
      }).toEqual({
        rows: [
          ['git commit -m fix', 'told you'],
          ['gh pr create', 'went ahead'],
          ['Post', 'you allowed it'],
        ],
        tab: 'Acting as you3',
        location: '/library?tab=rules&rules=acting&person=staff-1&task=task-1',
      });
    });

    it('says on an act that part of its request was not read, and on no other', () => {
      // Act
      renderSection(
        {
          acting: [
            { ...act, partlyUnread: true },
            { ...act, id: 'a2' },
          ],
        },
        '/library?tab=rules&rules=acting',
      );

      // Assert
      const rows = screen.getAllByRole('listitem');
      expect(
        rows.map((row) =>
          Boolean(
            within(row).queryByText(
              'Part of this request was not read, so this is not all it did.',
            ),
          ),
        ),
      ).toEqual([true, false]);
    });

    it.each([
      ['en', 'gh pr create… (cut: 5 more characters)'],
      ['pt-PT', 'gh pr create… (cortado: mais 5 caracteres)'],
    ])('says in %s how much of an act’s title was cut', async (language, expected) => {
      // Arrange
      await reactAct(() => i18n.changeLanguage(language));

      // Act
      renderSection(
        { acting: [{ ...act, title: 'gh pr create', titleCut: 5 }] },
        '/library?tab=rules&rules=acting',
      );
      const shown = document.querySelector('li .font-mono')?.textContent;
      await reactAct(() => i18n.changeLanguage('en'));

      // Assert
      expect(shown).toBe(expected);
    });

    it('says when nothing was done as you, and goes back to the rules', async () => {
      // Arrange
      const { user } = renderSection({}, '/library?tab=rules&rules=acting');

      // Act
      const none = screen.getByText('Nothing has been done as you on this floor yet.') !== null;
      await user.click(screen.getByRole('radio', { name: 'Autonomy' }));
      await user.click(screen.getByRole('radio', { name: 'Rules' }));
      await user.click(screen.getByRole('radio', { name: 'Rules' }));

      // Assert
      expect({ none, location: locationSpy.current }).toEqual({
        none: true,
        location: '/library?tab=rules',
      });
    });
  });

  describe('characters that would not show', () => {
    it('writes them out in the list, and edits the rule as it was saved', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      const rule = aRule({
        id: 'x',
        kind: 'limit',
        limitOn: 'command',
        title: 'No\u200Bpush',
        text: 'git\u00A0push \u202E*',
        floorId: 'floor-1',
      });
      const proposed = aRule({
        id: 'p',
        title: 'Do\u200Bcs',
        text: 'Write\u2066 them.',
        suggested: true,
      });
      const { user } = renderSection({ rules: [rule, proposed] }, undefined, client);
      const listed = {
        title: screen.getByRole('heading', { name: 'No\\u200bpush' }).textContent,
        text: screen.getByText(/git/).textContent,
        proposed: screen.getByRole('button', { name: 'Accept Do\\u200bcs' }).ariaLabel,
        proposedText: screen.getByText(/them\./).textContent,
      };

      // Act
      await user.click(screen.getByRole('button', { name: 'Edit No\\u200bpush' }));
      const form = screen.getByRole('form', { name: 'Edit No\\u200bpush' });
      await user.click(within(form).getByRole('button', { name: 'Save rule' }));

      // Assert
      expect({ listed, sent: sent(client) }).toEqual({
        listed: {
          title: 'No\\u200bpush',
          text: 'git\u00A0push \\u202e*',
          proposed: 'Accept Do\\u200bcs',
          proposedText: 'Write\\u2066 them.',
        },
        sent: [
          [
            'rules.update',
            expect.objectContaining({ title: 'No\u200Bpush', text: 'git\u00A0push \u202E*' }),
          ],
        ],
      });
    });
  });
});
