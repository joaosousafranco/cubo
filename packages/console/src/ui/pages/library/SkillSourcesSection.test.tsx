import type { SkillSourceView, SourceSkillView } from '@cubo/contract/contract/OfficeSnapshot';
import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import { act, screen, within } from '@testing-library/react';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aFloor, aSnapshot } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import i18n from '../../i18n/i18n';
import { floorsWith, SkillSourcesSection, SOURCE_SKILLS_SHOWN } from './SkillSourcesSection';

const REGISTRY: SkillSourceView = { id: 'src-1', kind: 'registry', url: 'https://skills.example/' };
const REPO: SkillSourceView = { id: 'src-2', kind: 'git', url: 'https://git.example/team/skills' };

const LINT: SourceSkillView = {
  name: 'lint',
  description: 'Lints the code',
  origin: 'skills/lint',
  ref: 'skills/lint/SKILL.md',
  files: 2,
  installed: false,
};
const DESIGN: SourceSkillView = {
  ...LINT,
  name: 'design',
  description: '',
  origin: 'skills/design',
  ref: 'skills/design/SKILL.md',
  files: 0,
  installed: true,
};

const FLOORS = [aFloor(), aFloor({ id: 'floor-2', name: 'billing', path: '/work/billing' })];

function renderSection(
  sources: SkillSourceView[] = [REGISTRY, REPO],
  client = new FakeOfficeClient(),
) {
  return renderWithOffice(<SkillSourcesSection />, {
    client,
    snapshot: aSnapshot({ skillSources: sources, floors: FLOORS }),
  });
}

describe('SkillSourcesSection', () => {
  it('lists the sources by kind and address, and explains what a source is', async () => {
    // Arrange
    const { user } = renderSection();

    // Act
    await user.click(screen.getByRole('button', { name: 'About Skill sources' }));

    // Assert
    const rows = within(screen.getByRole('region', { name: 'Skill sources' })).getAllByRole(
      'listitem',
    );
    expect({
      rows: rows.map((row) => [
        row.getAttribute('aria-label'),
        within(row).getByRole('img').getAttribute('aria-label'),
      ]),
      about: screen.getByRole('dialog').textContent,
    }).toEqual({
      rows: [
        ['https://skills.example/', 'Registry site'],
        ['https://git.example/team/skills', 'Git repository'],
      ],
      about: expect.stringContaining('Places to install skills from'),
    });
  });

  it('says so when there is no source', () => {
    // Act
    renderSection([]);

    // Assert
    expect(screen.getByText(/No sources yet/)).toBeInTheDocument();
  });

  it('adds a git repository, and keeps the form when the office refuses it', async () => {
    // Arrange
    const { user, client } = renderSection([]);
    client.commandResults['skillSources.add'] = Fail(
      new OfficeFailure({ name: 'InvalidSkillSourceFailure', message: 'Bad address' }),
    );
    await user.click(screen.getByRole('button', { name: 'Add skill source' }));
    const form = screen.getByRole('form', { name: 'Add skill source' });
    await user.click(within(form).getByRole('radio', { name: 'Git repository' }));
    await user.type(
      within(form).getByRole('textbox', { name: 'Address' }),
      ' https://git.example/team/skills ',
    );

    // Act
    await user.click(within(form).getByRole('button', { name: 'Add' }));
    const kept = screen.queryByRole('form', { name: 'Add skill source' }) !== null;
    delete client.commandResults['skillSources.add'];
    await user.click(within(form).getByRole('button', { name: 'Add' }));

    // Assert
    expect({
      kept,
      closed: screen.queryByRole('form'),
      sent: client.commands.map((command) => command.input),
    }).toEqual({
      kept: true,
      closed: null,
      sent: [
        { kind: 'git', url: 'https://git.example/team/skills', floorId: 'floor-1' },
        { kind: 'git', url: 'https://git.example/team/skills', floorId: 'floor-1' },
      ],
    });
  });

  it('adds a registry site by default and cancels', async () => {
    // Arrange
    const { user, client } = renderSection([]);
    await user.click(screen.getByRole('button', { name: 'Add skill source' }));
    const form = screen.getByRole('form', { name: 'Add skill source' });
    await user.click(within(form).getByRole('radio', { name: 'Git repository' }));
    await user.click(within(form).getByRole('radio', { name: 'Registry site' }));
    const placeholder = within(form)
      .getByRole('textbox', { name: 'Address' })
      .getAttribute('placeholder');

    // Act
    await user.click(within(form).getByRole('button', { name: 'Cancel' }));

    // Assert
    expect({ placeholder, form: screen.queryByRole('form'), sent: client.commands }).toEqual({
      placeholder: 'https://skills.example/…',
      form: null,
      sent: [],
    });
  });

  it("browses a source's skills while reading, then installs one", async () => {
    // Arrange
    const { user, client } = renderSection([REPO]);
    client.commandResults['skillSources.browse'] = Ok({ skills: [LINT, DESIGN] });
    client.heldCommands.add('skillSources.browse');
    await user.click(
      screen.getByRole('button', { name: 'Browse https://git.example/team/skills' }),
    );
    const reading = screen.getByRole('status').textContent;
    await act(async () => client.releaseCommands());
    const skills = screen.getByRole('region', {
      name: 'Skills of https://git.example/team/skills',
    });

    // Act
    await user.click(within(skills).getByRole('button', { name: 'Install lint' }));

    // Assert
    const [lint, design] = within(skills).getAllByRole('listitem');
    expect({
      reading,
      lint: lint!.textContent,
      design: design!.textContent,
      sent: client.commands.map((command) => [command.name, command.input]),
    }).toEqual({
      reading: 'Reading the source…',
      lint: 'lintLints the codeskills/lint · 2 more files in its folderInstalled',
      design: 'designskills/designInstalled',
      sent: [
        ['skillSources.browse', { sourceId: 'src-2' }],
        ['skillSources.install', { sourceId: 'src-2', ref: 'skills/lint/SKILL.md' }],
      ],
    });
  });

  it('marks the agent types a repository keeps', async () => {
    // Arrange
    const { user, client } = renderSection([REPO]);
    const reviewer = {
      ...LINT,
      name: 'Reviewer',
      ref: 'agents/reviewer/AGENT.md',
      kind: 'agentType',
    };
    client.commandResults['skillSources.browse'] = Ok({ skills: [LINT, reviewer] });

    // Act
    await user.click(
      screen.getByRole('button', { name: 'Browse https://git.example/team/skills' }),
    );

    // Assert
    expect(
      ['lint', 'Reviewer'].map(
        (name) => within(screen.getByRole('listitem', { name })).queryByText('Agent type') !== null,
      ),
    ).toEqual([false, true]);
  });

  it('keeps the install button when the office refuses the install', async () => {
    // Arrange
    const { user, client } = renderSection([REPO]);
    client.commandResults['skillSources.browse'] = Ok({ skills: [{ ...LINT, files: 1 }] });
    client.commandResults['skillSources.install'] = Fail(
      new OfficeFailure({ name: 'InvalidSkillFailure', message: 'Taken' }),
    );
    await user.click(
      screen.getByRole('button', { name: 'Browse https://git.example/team/skills' }),
    );

    // Act
    await user.click(await screen.findByRole('button', { name: 'Install lint' }));

    // Assert
    expect({
      button: screen.getByRole('button', { name: 'Install lint' }).hasAttribute('disabled'),
      files: screen.getByText(/1 more file in its folder/) !== null,
    }).toEqual({ button: false, files: true });
  });

  it('filters a long list, shows how many it shows, and says when a source offers nothing', async () => {
    // Arrange
    const many = Array.from({ length: SOURCE_SKILLS_SHOWN + 5 }, (_, i) => ({
      ...LINT,
      name: `skill-${i}`,
      ref: `r${i}`,
    }));
    const { user, client } = renderSection([REPO, REGISTRY]);
    client.commandResults['skillSources.browse'] = Ok({ skills: many });
    await user.click(
      screen.getByRole('button', { name: 'Browse https://git.example/team/skills' }),
    );
    const counted = (await screen.findByText(/Showing/)).textContent;

    // Act
    await user.type(
      screen.getByRole('searchbox', { name: 'Filter this source’s skills' }),
      'skill-54',
    );
    client.commandResults['skillSources.browse'] = Fail(
      new OfficeFailure({ name: 'SkillSourceFailure', message: 'Down' }),
    );
    await user.click(screen.getByRole('button', { name: 'Browse https://skills.example/' }));

    // Assert
    expect({
      counted,
      filtered: within(
        screen.getByRole('region', { name: 'Skills of https://git.example/team/skills' }),
      )
        .getAllByRole('listitem')
        .map((row) => row.getAttribute('aria-label')),
      empty: await screen.findByText('This source offers no skills.'),
    }).toEqual({ counted: 'Showing 50 of 55', filtered: ['skill-54'], empty: expect.anything() });
  });

  it('hides the skills again, and ignores an answer that comes after', async () => {
    // Arrange
    const { user, client } = renderSection([REPO]);
    client.heldCommands.add('skillSources.browse');
    const browse = screen.getByRole('button', { name: 'Browse https://git.example/team/skills' });
    await user.click(browse);

    // Act
    await user.click(
      screen.getByRole('button', { name: 'Hide the skills of https://git.example/team/skills' }),
    );
    await act(async () => client.releaseCommands());

    // Assert
    expect({
      status: screen.queryByRole('status'),
      expanded: browse.getAttribute('aria-expanded'),
    }).toEqual({
      status: null,
      expanded: 'false',
    });
  });

  it('removes a source only once the user confirms', async () => {
    // Arrange
    const { user, client } = renderSection([REPO]);
    await user.click(
      screen.getByRole('button', { name: 'Remove https://git.example/team/skills' }),
    );
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(
      screen.getByRole('button', { name: 'Remove https://git.example/team/skills' }),
    );

    // Act
    await user.click(screen.getByRole('button', { name: 'Remove' }));

    // Assert
    expect(client.commands).toEqual([
      { name: 'skillSources.remove', input: { sourceId: 'src-2' } },
    ]);
  });

  it('speaks Portuguese', () => {
    // Arrange
    renderSection([]);

    // Act
    act(() => {
      void i18n.changeLanguage('pt-PT');
    });

    // Assert
    expect(screen.getByRole('region', { name: 'Fontes de skills' })).toBeInTheDocument();
  });

  describe('registries', () => {
    const SYNCED: SkillSourceView = {
      ...REPO,
      name: 'Team skills',
      ref: 'v1',
      syncAtStart: true,
      sync: {
        state: 'synced',
        at: '2026-12-11T10:00:00.000Z',
        route: 'ssh',
        commit: 'abc1234def',
        skills: 3,
        agentTypes: 1,
        taken: ['lint'],
        unreadable: 2,
      },
    };

    it('adds a git repository with a name, a pin and sync at start, on every floor', async () => {
      // Arrange
      const { user, client } = renderSection([]);
      await user.click(screen.getByRole('button', { name: 'Add skill source' }));
      const form = screen.getByRole('form', { name: 'Add skill source' });
      await user.click(within(form).getByRole('radio', { name: 'Git repository' }));
      await user.type(
        within(form).getByRole('textbox', { name: 'Address' }),
        'https://git.example/team/skills',
      );
      await user.type(within(form).getByRole('textbox', { name: 'Name (optional)' }), ' Team ');
      await user.type(
        within(form).getByRole('textbox', { name: 'Commit, tag or branch (optional)' }),
        'v1',
      );
      await user.click(
        within(form).getByRole('switch', { name: 'Sync each time the office starts' }),
      );
      await user.click(within(form).getByRole('switch', { name: 'Only on orders-api' }));

      // Act
      await user.click(within(form).getByRole('button', { name: 'Add' }));

      // Assert
      expect(client.commands).toEqual([
        {
          name: 'skillSources.add',
          input: {
            kind: 'git',
            url: 'https://git.example/team/skills',
            name: 'Team',
            ref: 'v1',
            syncAtStart: true,
          },
        },
      ]);
    });

    it('adds a registry site with a name only', async () => {
      // Arrange
      const { user, client } = renderSection([]);
      await user.click(screen.getByRole('button', { name: 'Add skill source' }));
      const form = screen.getByRole('form', { name: 'Add skill source' });
      await user.type(
        within(form).getByRole('textbox', { name: 'Address' }),
        'https://skills.example/',
      );
      await user.type(within(form).getByRole('textbox', { name: 'Name (optional)' }), 'Site');

      // Act
      await user.click(within(form).getByRole('button', { name: 'Add' }));

      // Assert
      expect({
        sent: client.commands[0]?.input,
        pin: within(form).queryByRole('textbox', { name: 'Commit, tag or branch (optional)' }),
      }).toEqual({
        sent: {
          kind: 'registry',
          url: 'https://skills.example/',
          name: 'Site',
          floorId: 'floor-1',
        },
        pin: null,
      });
    });

    it('shows a synced registry: its name, pin, route and what its last sync brought, and syncs it again', async () => {
      // Arrange
      const { user, client } = renderSection([SYNCED]);
      const row = screen.getByRole('listitem', { name: REPO.url });

      // Act
      await user.click(within(row).getByRole('button', { name: 'Sync Team skills' }));

      // Assert
      expect({
        text: row.textContent,
        sent: client.commands,
      }).toEqual({
        text: expect.stringMatching(
          /Team skills.*v1.*Over SSH.*abc1234 · 3 skills · 1 agent type.*library has them from elsewhere: lint.*2 left out/,
        ),
        sent: [{ name: 'skillSources.sync', input: { sourceId: 'src-2' } }],
      });
    });

    it('says when a registry syncs, never synced, or failed, and syncs every repository at once', async () => {
      // Arrange
      const syncing: SkillSourceView = {
        ...REPO,
        sync: { state: 'syncing', at: '2026-12-11T10:00:00.000Z' },
      };
      const failed: SkillSourceView = {
        ...REPO,
        id: 'src-3',
        url: 'https://git.example/team/other',
        sync: { state: 'failed', at: '2026-12-11T10:00:00.000Z', message: 'could not be cloned' },
      };
      const never: SkillSourceView = { ...REPO, id: 'src-4', url: 'https://git.example/team/new' };
      const { user, client } = renderSection([REGISTRY, syncing, failed, never]);
      const syncAll = screen.getByRole('button', { name: 'Sync every repository' });
      const disabled = syncAll.hasAttribute('disabled');
      const { unmount } = renderSection([failed]);

      // Act
      await user.click(screen.getAllByRole('button', { name: 'Sync every repository' })[1]!);
      unmount();

      // Assert
      expect({
        disabled,
        status: screen.getByRole('status').textContent,
        failed: screen.getByText(/The last sync failed: could not be cloned/) !== null,
        never: screen.getByText(/Not synced yet/) !== null,
        rowSync: screen
          .getByRole('button', { name: 'Sync https://git.example/team/skills' })
          .hasAttribute('disabled'),
        sent: client.commands,
      }).toEqual({
        disabled: true,
        status: 'Syncing…',
        failed: true,
        never: true,
        rowSync: true,
        sent: [],
      });
    });

    it('shows the commit of a sync the office stopped, with no counts yet', () => {
      // Act
      renderSection([
        {
          ...REPO,
          sync: {
            state: 'failed',
            at: '2026-12-11T10:00:00.000Z',
            commit: 'abc1234',
            message: 'Stopped.',
          },
        },
      ]);

      // Assert
      expect(screen.getByText(/abc1234/).textContent).toMatch(
        /abc1234 · 0 skills · 0 agent types$/,
      );
    });

    it('turns a registry off and on for the floor shown', async () => {
      // Arrange
      const { user, client } = renderSection([
        REPO,
        { ...REPO, id: 'src-3', url: 'https://git.example/b', floors: ['floor-2'] },
      ]);
      const [everywhere, elsewhere] = screen.getAllByRole('switch', { name: 'On orders-api' });

      // Act
      await user.click(everywhere!);
      await user.click(elsewhere!);

      // Assert
      expect({
        checked: [everywhere, elsewhere].map((one) => one!.getAttribute('aria-checked')),
        sent: client.commands.map((command) => command.input),
      }).toEqual({
        checked: ['true', 'false'],
        sent: [
          { sourceId: 'src-2', floors: ['floor-2'] },
          { sourceId: 'src-3', floors: null },
        ],
      });
    });

    it("changes a registry's name, pin and sync at start, and a site's name, or cancels", async () => {
      // Arrange
      const { user, client } = renderSection([REGISTRY, SYNCED]);
      await user.click(screen.getByRole('button', { name: 'Change Team skills' }));
      const form = screen.getByRole('form', { name: 'Change Team skills' });
      await user.clear(within(form).getByRole('textbox', { name: 'Name (optional)' }));
      await user.clear(
        within(form).getByRole('textbox', { name: 'Commit, tag or branch (optional)' }),
      );
      await user.click(
        within(form).getByRole('switch', { name: 'Sync each time the office starts' }),
      );
      await user.click(within(form).getByRole('button', { name: 'Save' }));
      await user.click(screen.getByRole('button', { name: `Change ${REGISTRY.url}` }));
      const site = screen.getByRole('form', { name: `Change ${REGISTRY.url}` });
      await user.type(within(site).getByRole('textbox', { name: 'Name (optional)' }), 'Site');

      // Act
      await user.click(within(site).getByRole('button', { name: 'Save' }));
      await user.click(screen.getByRole('button', { name: `Change ${REGISTRY.url}` }));
      await user.click(screen.getByRole('button', { name: 'Cancel' }));
      client.commandResults['skillSources.update'] = Fail(
        new OfficeFailure({ name: 'X', message: 'No' }),
      );
      await user.click(screen.getByRole('button', { name: 'Change Team skills' }));
      await user.click(screen.getByRole('button', { name: 'Save' }));

      // Assert
      expect({
        sent: client.commands.map((command) => command.input),
        stillOpen: screen.queryByRole('form', { name: 'Change Team skills' }) !== null,
      }).toEqual({
        sent: [
          { sourceId: 'src-2', name: null, ref: null, syncAtStart: false },
          { sourceId: 'src-1', name: 'Site' },
          { sourceId: 'src-2', name: 'Team skills', ref: 'v1', syncAtStart: true },
        ],
        stillOpen: true,
      });
    });
  });

  it.each([
    ['off on one floor of every floor', undefined, false, ['floor-2']],
    ['on again on every floor', ['floor-2'], true, null],
    ['on for one floor more', [], true, ['floor-1']],
  ])('works out the floors when it is turned %s', (_, floors, on, expected) => {
    // Act
    const result = floorsWith({ ...REPO, ...(floors ? { floors } : {}) }, FLOORS[0]!, on, FLOORS);

    // Assert
    expect(result).toEqual(expected);
  });
});
