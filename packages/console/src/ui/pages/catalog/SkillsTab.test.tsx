import type { SkillView } from '@cubo/contract/contract/OfficeSnapshot';
import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import { act, screen, within } from '@testing-library/react';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aFloor, anAgentType, aSnapshot } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { settle } from '../../../../test/settle';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import i18n from '../../i18n/i18n';
import { LibraryPage } from '../library/LibraryPage';
import { SKILLS_PER_PAGE, skillBody } from './SkillsTab';

const REVIEW_TEXT =
  '---\nname: review\ndescription: Reviews a change before it lands\n---\n\n# Review\n\nRead the diff.';
const PLAN_TEXT = '---\nname: plan\ndescription: Plans the work\n---\nList the steps.';

const REVIEW: SkillView = {
  id: 'review',
  description: 'Reviews a change before it lands',
  userInvocable: true,
  builtIn: true,
};

const PLAN: SkillView = {
  id: 'plan',
  description: 'Plans the work',
  userInvocable: false,
  builtIn: false,
};

/** The skills tab lives in the library, next to the agent types and the rules. */
const SKILLS_ROUTE = { route: '/library?tab=skills', path: '/library' } as const;

function renderPage(skills: SkillView[] = [REVIEW, PLAN], client = new FakeOfficeClient()) {
  client.commandResults['skills.text'] ??= Ok({ text: PLAN_TEXT });
  return renderWithOffice(<LibraryPage />, {
    client,
    snapshot: aSnapshot({
      skills,
      agentTypes: [
        anAgentType({ skills: ['review'] }),
        anAgentType({ id: 'qa', title: 'QA', skills: ['review'] }),
      ],
      // A rule the current floor proposed, so the library counts its floor's suggestions on the rules tab.
      rules: [
        {
          id: 'r1',
          kind: 'instruction',
          title: 'Tests first',
          text: 'Write the test first.',
          floorId: 'floor-1',
          suggested: true,
          builtIn: false,
          createdAt: '2026-12-12T10:00:00.000Z',
        },
      ],
    }),
    ...SKILLS_ROUTE,
  });
}

const sent = (client: FakeOfficeClient) =>
  client.commands
    .filter((command) => command.name !== 'skills.folder' && command.name !== 'skills.text')
    .map((command) => [command.name, command.input]);

const textsAsked = (client: FakeOfficeClient) =>
  client.commands
    .filter((command) => command.name === 'skills.text')
    .map((command) => [command.name, command.input]);

describe('skillBody', () => {
  it('leaves out the frontmatter, and keeps a text without it whole', () => {
    // Act
    const bodies = [skillBody(PLAN_TEXT), skillBody('Just text.')];

    // Assert
    expect(bodies).toEqual(['List the steps.', 'Just text.']);
  });
});

describe('SkillsTab', () => {
  it('adds and removes office-wide skills when there is no floor', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const { user } = renderWithOffice(<LibraryPage />, {
      client,
      snapshot: aSnapshot({ floors: [], skills: [PLAN] }),
      ...SKILLS_ROUTE,
    });

    // Act
    await user.click(screen.getByRole('button', { name: 'Add skill' }));
    await user.click(
      within(screen.getByRole('form', { name: 'Add skill' })).getByRole('button', { name: 'Save' }),
    );
    await user.click(screen.getByRole('button', { name: 'Remove plan' }));
    await user.click(screen.getByRole('button', { name: 'Remove' }));

    // Assert
    expect(
      sent(client).map(([name, input]) => [name, JSON.stringify(input).includes('floorId')]),
    ).toEqual([
      ['skills.add', false],
      ['skills.remove', false],
    ]);
  });

  it('lists the skills with what they are for and which agent types use them', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['skills.text'] = Ok({ text: REVIEW_TEXT });

    // Act
    renderPage([REVIEW, PLAN], client);

    await settle();

    // Assert
    const [review, plan] = screen.getAllByRole('listitem');
    expect({
      review: within(review!).getByText('Used by Software Engineer, QA').textContent,
      reviewBadges: [
        within(review!).queryByText('Built in'),
        within(review!).queryByText('By name'),
      ].map(Boolean),
      preview: within(review!).getByRole('heading', { name: 'Review' }).textContent,
      plan: within(plan!).getByText('No agent type uses it yet').textContent,
      planBadges: [within(plan!).queryByText('Built in'), within(plan!).queryByText('By name')].map(
        Boolean,
      ),
    }).toEqual({
      review: 'Used by Software Engineer, QA',
      reviewBadges: [true, true],
      preview: 'Review',
      plan: 'No agent type uses it yet',
      planBadges: [false, false],
    });
  });

  it('shows a skill’s source, and its preview again', async () => {
    // Arrange
    const { user } = renderPage([PLAN]);
    const card = screen.getByRole('listitem');

    // Act
    await user.click(within(card).getByRole('radio', { name: 'Source' }));
    const source = card.querySelector('pre')?.textContent;
    await user.click(within(card).getByRole('radio', { name: 'Preview' }));

    // Assert
    expect({ source, pre: card.querySelector('pre') }).toEqual({ source: PLAN_TEXT, pre: null });
  });

  it('asks for a skill’s text only when it is opened, and says so while it loads', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.heldCommands.add('skills.text');
    const { user } = renderPage([PLAN], client);
    const card = screen.getByRole('listitem');

    // Act
    const loading = within(card).getByRole('status').textContent;
    await act(async () => client.releaseCommands());
    const loaded = card.querySelector('div.overflow-auto')?.textContent;

    // Assert
    expect({ loading, loaded, asked: textsAsked(client) }).toEqual({
      loading: 'Loading plan…',
      loaded: 'List the steps.',
      asked: [['skills.text', { skillId: 'plan' }]],
    });
    expect(user).toBeDefined();
  });

  it('leaves edit mode and says so when the text cannot be read, instead of trapping the card', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['skills.text'] = Fail(
      new OfficeFailure({ name: 'SkillNotFoundFailure', message: 'Gone' }),
    );
    const { user } = renderPage([PLAN], client);
    const card = screen.getByRole('listitem');

    // Act
    await user.click(within(card).getByRole('button', { name: 'Edit' }));

    // Assert
    expect({
      alert: within(card).getByRole('alert').textContent,
      status: within(card).queryByRole('status'),
      form: screen.queryByRole('form', { name: 'Edit plan' }),
      toolbar: within(card).queryByRole('button', { name: 'Edit' }) !== null,
      asked: textsAsked(client).length,
    }).toEqual({
      alert: 'Could not load plan.',
      status: null,
      form: null,
      toolbar: true,
      asked: 2,
    });
  });

  it('reads the text again when an edit begins, so Save never starts from an old text', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['skills.text'] = Ok({ text: 'Old steps.' });
    const { user } = renderPage([PLAN], client);
    const card = screen.getByRole('listitem');
    client.commandResults['skills.text'] = Ok({ text: 'New steps.' });

    // Act
    await user.click(within(card).getByRole('button', { name: 'Edit' }));
    const form = screen.getByRole('form', { name: 'Edit plan' });

    // Assert
    expect({
      field: within(form).getByRole('textbox').textContent,
      asked: textsAsked(client).length,
    }).toEqual({ field: 'New steps.', asked: 2 });
  });

  it('reads the text again when the card is opened after the files view', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['skills.text'] = Ok({ text: 'Old steps.' });
    const files = [{ path: 'run.sh', size: 9 }];
    const { user } = renderPage([{ ...PLAN, files }], client);
    const card = screen.getByRole('listitem');
    await user.click(within(card).getByRole('radio', { name: '1 file' }));
    client.commandResults['skills.text'] = Ok({ text: 'New steps.' });

    // Act
    await user.click(within(card).getByRole('radio', { name: 'Preview' }));

    // Assert
    expect({
      shown: card.querySelector('div.overflow-auto')?.textContent,
      asked: textsAsked(client).length,
    }).toEqual({ shown: 'New steps.', asked: 2 });
  });

  it('stops waiting for a text once its card is gone', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.heldCommands.add('skills.text');
    const { unmount } = renderPage([PLAN], client);

    // Act
    unmount();
    await act(async () => client.releaseCommands());

    // Assert
    expect(textsAsked(client)).toEqual([['skills.text', { skillId: 'plan' }]]);
  });

  it('lists the files of a skill’s folder and reads one when picked', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['skills.file'] = Ok({ text: 'echo lint' });
    const files = [
      { path: 'run.sh', size: 9 },
      { path: 'notes.md', size: 1 },
    ];
    const { user } = renderPage([{ ...PLAN, files }], client);
    const card = screen.getByRole('listitem');

    // Act
    await user.click(within(card).getByRole('radio', { name: '2 files' }));
    const sizes = within(card)
      .getAllByText(/character/)
      .map((size) => size.textContent);
    await user.click(within(card).getByRole('button', { name: 'notes.md' }));
    client.commandResults['skills.file'] = Ok({ nope: true });
    await user.click(within(card).getByRole('button', { name: 'run.sh' }));
    await user.click(within(card).getByRole('radio', { name: '2 files' }));

    // Assert
    expect({
      sizes,
      shown: card.querySelector('pre')?.parentElement?.getAttribute('aria-label'),
      asked: client.commands.filter((command) => command.name === 'skills.file').length,
    }).toEqual({ sizes: ['9 characters', '1 character'], shown: 'notes.md', asked: 2 });
  });

  it('copies a skill to another floor, and offers no copy with one floor', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const { user } = renderWithOffice(<LibraryPage />, {
      client,
      snapshot: aSnapshot({
        skills: [PLAN],
        floors: [aFloor(), aFloor({ id: 'floor-2', name: 'billing' })],
      }),
      ...SKILLS_ROUTE,
    });

    // Act
    await user.click(screen.getByRole('button', { name: 'Copy plan to another floor' }));
    await user.click(await screen.findByRole('menuitem', { name: 'To billing' }));

    // Assert
    expect(sent(client)).toEqual([['skills.copy', { skillId: 'plan', floorId: 'floor-2' }]]);
  });

  it('writes a new skill or changes one with an agent', async () => {
    // Arrange
    const { user } = renderPage([PLAN]);

    // Act
    await user.click(screen.getByRole('button', { name: 'Write with an agent' }));
    const fresh = await screen.findByText(/writes the SKILL.md with you/);
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Change plan with an agent' }));

    // Assert
    expect({
      fresh: fresh !== null,
      change: (await screen.findByText(/changes a copy of the file/)) !== null,
    }).toEqual({
      fresh: true,
      change: true,
    });
  });

  it('tags a registry’s skill and offers no edit, change, copy or removal', async () => {
    // Act
    renderWithOffice(<LibraryPage />, {
      snapshot: aSnapshot({
        skills: [{ ...PLAN, registry: 'src-1' }],
        skillSources: [{ id: 'src-1', kind: 'git', url: 'https://git.example/team/skills' }],
      }),
      ...SKILLS_ROUTE,
    });

    await settle();

    // Assert
    const card = screen.getByRole('listitem', { name: 'plan' });
    expect({
      tag: within(card).queryByText('From git.example/team/skills') !== null,
      readOnly: within(card).queryByText(/Read-only/) !== null,
      remove: within(card).queryByRole('button', { name: 'Remove plan' }),
      edit: within(card).queryByRole('button', { name: 'Edit' }),
    }).toEqual({ tag: true, readOnly: true, remove: null, edit: null });
  });

  it('says so when the library is empty', async () => {
    // Act
    renderPage([]);

    await settle();

    // Assert
    expect({
      none: screen.getByText('No skills yet. Add one with a SKILL.md.').textContent,
      filter: screen.queryByRole('searchbox'),
    }).toEqual({ none: 'No skills yet. Add one with a SKILL.md.', filter: null });
  });

  it('filters by name or description, and says when nothing matches', async () => {
    // Arrange
    const { user } = renderPage();

    // Act
    await user.type(screen.getByRole('searchbox', { name: 'Filter skills' }), 'PLANS');
    const matched = screen.getAllByRole('listitem').map((item) => item.getAttribute('aria-label'));
    await user.type(screen.getByRole('searchbox', { name: 'Filter skills' }), 'zzz');

    // Assert
    expect({ matched, none: screen.getByText('No skill matches.').textContent }).toEqual({
      matched: ['plan'],
      none: 'No skill matches.',
    });
  });

  it('pages through a long library', async () => {
    // Arrange
    const many = Array.from({ length: SKILLS_PER_PAGE + 2 }, (_, index) => ({
      ...PLAN,
      id: `skill-${index}`,
    }));
    const { user } = renderPage(many);
    const names = () =>
      screen.getAllByRole('listitem').map((item) => item.getAttribute('aria-label'));

    // Act
    const first = names().length;
    await user.click(screen.getByRole('button', { name: 'Next' }));
    const second = names();
    const atEnd = screen.getByRole('button', { name: 'Next' }).hasAttribute('disabled');
    await user.click(screen.getByRole('button', { name: 'Previous' }));

    // Assert
    expect({ first, second, atEnd, back: names()[0] }).toEqual({
      first: SKILLS_PER_PAGE,
      second: ['skill-10', 'skill-11'],
      atEnd: true,
      back: 'skill-0',
    });
  });

  it('adds a skill, keeping the form when the office refuses it', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['skills.add'] = Fail(
      new OfficeFailure({ name: 'InvalidSkillFailure', message: 'No name' }),
    );
    const { user } = renderPage([], client);
    await user.click(screen.getByRole('button', { name: 'Add skill' }));
    const form = screen.getByRole('form', { name: 'Add skill' });
    const text = within(form).getByRole('textbox', { name: 'SKILL.md' });

    // Act
    await user.clear(text);
    await user.type(text, 'Bad');
    await user.click(within(form).getByRole('button', { name: 'Save' }));
    const kept = screen.queryByRole('form', { name: 'Add skill' }) !== null;
    delete client.commandResults['skills.add'];
    await user.click(within(form).getByRole('button', { name: 'Save' }));

    // Assert
    expect({ kept, sent: sent(client), form: screen.queryByRole('form') }).toEqual({
      kept: true,
      sent: [
        ['skills.add', { text: 'Bad', floorId: 'floor-1' }],
        ['skills.add', { text: 'Bad', floorId: 'floor-1' }],
      ],
      form: null,
    });
  });

  it('edits a skill, or leaves it as it was', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const { user } = renderPage([PLAN], client);

    // Act
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const form = screen.getByRole('form', { name: 'Edit plan' });
    await user.type(within(form).getByRole('textbox', { name: 'SKILL.md' }), ' Then do them.');
    await user.click(within(form).getByRole('button', { name: 'Save' }));

    // Assert
    expect(sent(client)).toEqual([
      ['skills.update', { skillId: 'plan', text: `${PLAN_TEXT} Then do them.` }],
    ]);
  });

  it('shows the edited text after a save, and keeps the old one when the save fails', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const { user } = renderPage([PLAN], client);
    const edit = async (typed: string) => {
      await user.click(screen.getByRole('button', { name: 'Edit' }));
      const form = screen.getByRole('form', { name: 'Edit plan' });
      await user.type(within(form).getByRole('textbox', { name: 'SKILL.md' }), typed);
      await user.click(within(form).getByRole('button', { name: 'Save' }));
    };

    // Act
    client.commandResults['skills.update'] = Fail(
      new OfficeFailure({ name: 'InvalidSkillFailure', message: 'Nope' }),
    );
    await edit(' Lost.');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    const afterFailure = screen.getByRole('listitem').textContent?.includes('Lost.');
    client.commandResults['skills.update'] = Ok(null);
    await edit(' Kept.');
    const afterSave = screen.getByRole('listitem').textContent?.includes('Kept.');

    // Assert
    expect({ afterFailure, afterSave, reads: textsAsked(client).length }).toEqual({
      afterFailure: false,
      afterSave: true,
      reads: 3,
    });
  });

  it('removes a skill only once the user confirms', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const { user } = renderPage([PLAN], client);

    // Act
    await user.click(screen.getByRole('button', { name: 'Remove plan' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Remove plan' }));
    const question = screen.getByText(/other floors keep it/).textContent;
    await user.click(screen.getByRole('button', { name: 'Remove' }));

    // Assert
    expect({ question, sent: sent(client) }).toEqual({
      question:
        'Remove plan from orders-api? Its agents here stop using it; other floors keep it, and you can add it back.',
      sent: [['skills.remove', { skillId: 'plan', floorId: 'floor-1' }]],
    });
  });

  it('asks before removing a skill of the floor’s own, which its types lose', async () => {
    // Arrange
    const { user } = renderPage([{ ...PLAN, floors: ['floor-1'] }]);

    // Act
    await user.click(screen.getByRole('button', { name: 'Remove plan' }));

    // Assert
    expect(screen.getByText(/Agent types that use it lose it/).textContent).toBe(
      'Remove plan? Agent types that use it lose it.',
    );
  });

  it('lists the office-wide skills the floor removed, and adds one back', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const { user } = renderWithOffice(<LibraryPage />, {
      client,
      snapshot: aSnapshot({
        floors: [aFloor({ hiddenSkills: ['review', 'plan', 'gone'] })],
        skills: [REVIEW, PLAN, { ...PLAN, id: 'own', floors: ['floor-2'] }],
      }),
      ...SKILLS_ROUTE,
    });

    // Act
    const section = screen.getByRole('region', { name: 'Removed from orders-api' });
    const listed = within(section)
      .getAllByRole('listitem')
      .map((item) => item.getAttribute('aria-label'));
    const badge = within(section).getByText('Built in').textContent;
    const shown = screen
      .getAllByRole('heading', { level: 2 })
      .map((heading) => heading.textContent);
    await user.click(
      within(section).getByRole('button', { name: 'Add review back to orders-api' }),
    );

    // Assert
    expect({ listed, badge, inLibrary: shown.includes('review'), sent: sent(client) }).toEqual({
      listed: ['review', 'plan'],
      badge: 'Built in',
      inLibrary: false,
      sent: [['skills.copy', { skillId: 'review', floorId: 'floor-1' }]],
    });
  });

  it('lists nothing as removed when the floor removed no skill', async () => {
    // Act
    renderPage();

    await settle();

    // Assert
    expect(screen.queryByRole('region', { name: /Removed from/ })).toBeNull();
  });

  it('lists the skills the floor’s folder keeps, read-only, after the library’s own', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['skills.folder'] = Ok({
      skills: [{ ...PLAN, text: PLAN_TEXT, id: 'deploy', path: '.claude/skills/deploy/SKILL.md' }],
    });

    // Act
    renderPage([PLAN], client);
    const section = await screen.findByRole('region', { name: 'In the orders-api folder' });

    // Assert
    const card = within(section).getByRole('listitem');
    expect({
      asked: client.commands.find((command) => command.name === 'skills.folder'),
      id: card.getAttribute('aria-label'),
      path: within(card).getByText('.claude/skills/deploy/SKILL.md').textContent,
      edit: within(card).queryByRole('button', { name: 'Edit' }),
    }).toEqual({
      asked: { name: 'skills.folder', input: { floorId: 'floor-1' } },
      id: 'deploy',
      path: '.claude/skills/deploy/SKILL.md',
      edit: null,
    });
  });

  it('shows no folder section without floors, and ignores an answer that comes too late', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['skills.folder'] = Ok({ skills: [{ ...PLAN, path: 'p' }] });

    // Act
    const { unmount } = renderWithOffice(<LibraryPage />, {
      client,
      snapshot: aSnapshot({ floors: [], skills: [] }),
      ...SKILLS_ROUTE,
    });
    const noFloor = client.commands.length;
    unmount();
    renderPage([], client).unmount();
    await act(async () => {});

    // Assert
    expect({ noFloor, region: screen.queryByRole('region') }).toEqual({ noFloor: 0, region: null });
  });

  it('speaks Portuguese', async () => {
    // Arrange
    renderPage([PLAN]);

    // Act
    act(() => {
      void i18n.changeLanguage('pt-PT');
    });

    await settle();

    // Assert
    expect(screen.getByText(/As skills de orders-api/).textContent).toContain(
      'as que a sua pasta traz',
    );
  });
});
