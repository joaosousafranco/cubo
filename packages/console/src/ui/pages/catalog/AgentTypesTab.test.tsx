import { screen, within } from '@testing-library/react';

import type { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aFloor, anAgentType, aSnapshot } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { AgentTypesActions, AgentTypesTab, TYPES_PER_PAGE } from './AgentTypesTab';

/** The library's agent types as the page shows them: its header actions above the section's body. */
const Section = () => (
  <>
    <AgentTypesActions />
    <AgentTypesTab />
  </>
);

/** The commands the user's actions sent: the tab's own read of the floor's folder left out. */
const acted = (client: FakeOfficeClient) =>
  client.commands.filter((command) => command.name !== 'agentTypes.folder');

describe('AgentTypesTab', () => {
  const snapshot = aSnapshot({
    agentTypes: [
      anAgentType(),
      anAgentType({
        id: 'reviewer',
        title: 'Reviewer',
        harnessId: 'gone',
        defaultRunMode: 'plan',
        builtIn: false,
      }),
    ],
  });

  it('describes each agent type with its harness and run mode, and one on any harness as such', () => {
    // Arrange
    const anyHarness = anAgentType({ id: 'any', title: 'Any', anyHarness: true });

    // Act
    renderWithOffice(<Section />, {
      snapshot: { ...snapshot, agentTypes: [...snapshot.agentTypes, anyHarness] },
    });

    // Assert
    expect(
      ['Software Engineer', 'Reviewer', 'Any'].map((title) =>
        within(screen.getByRole('generic', { name: title }))
          .getAllByRole('definition')
          .map((value) => value.textContent),
      ),
    ).toEqual([
      ['Claude Code', 'Careful'],
      ['gone', 'Plan first'],
      ['Any harness (the office’s: Claude Code)', 'Careful'],
    ]);
  });

  it('marks only the built-in agent types', () => {
    // Act
    renderWithOffice(<Section />, { snapshot });

    // Assert
    expect([
      within(screen.getByRole('generic', { name: 'Software Engineer' })).queryByText('Built in'),
      within(screen.getByRole('generic', { name: 'Reviewer' })).queryByText('Built in'),
    ]).toEqual([expect.any(HTMLElement), null]);
  });

  it('creates a new agent type', async () => {
    // Arrange
    const { user } = renderWithOffice(<Section />, { snapshot });

    // Act
    await user.click(screen.getByRole('button', { name: 'New agent type' }));

    // Assert
    expect(await screen.findByRole('dialog', { name: 'New agent type' })).toBeInTheDocument();
  });

  it('writes a new type or changes one with an agent', async () => {
    // Arrange
    const { user } = renderWithOffice(<Section />, { snapshot: aSnapshot() });

    // Act
    await user.click(screen.getByRole('button', { name: 'Write with an agent' }));
    const fresh = await screen.findByText(/writes the AGENT.md with you/);
    await user.keyboard('{Escape}');
    await user.click(
      screen.getByRole('button', { name: 'Change Software Engineer with an agent' }),
    );

    // Assert
    expect({
      fresh: fresh !== null,
      change: (await screen.findByText(/changes a copy of the file/)) !== null,
    }).toEqual({
      fresh: true,
      change: true,
    });
  });

  it('opens a type’s AGENT.md, and one to write a new type', async () => {
    // Arrange
    const { user } = renderWithOffice(<Section />, { snapshot: aSnapshot() });

    // Act
    await user.click(screen.getByRole('button', { name: 'AGENT.md' }));
    const shown = await screen.findByRole('dialog', { name: 'Software Engineer as an AGENT.md' });
    await user.click(within(shown).getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Write an AGENT.md' }));

    // Assert
    expect(
      await screen.findByRole('dialog', { name: 'New agent type from an AGENT.md' }),
    ).toBeInTheDocument();
  });

  it('edits an agent type', async () => {
    // Arrange
    const { user } = renderWithOffice(<Section />, { snapshot });

    // Act
    await user.click(
      within(screen.getByRole('generic', { name: 'Reviewer' })).getByRole('button', {
        name: 'Edit agent type',
      }),
    );

    // Assert
    expect(await screen.findByRole('textbox', { name: 'Title' })).toHaveValue('Reviewer');
  });

  it('removes an agent type', async () => {
    // Arrange
    const { user, client } = renderWithOffice(<Section />, { snapshot });

    // Act
    await user.click(
      within(screen.getByRole('generic', { name: 'Reviewer' })).getByRole('button', {
        name: 'Remove from orders-api',
      }),
    );

    // Assert
    expect(acted(client)).toEqual([
      { name: 'agentTypes.remove', input: { agentTypeId: 'reviewer', floorId: 'floor-1' } },
    ]);
  });

  it('filters and pages a long list of types, and says when nothing matches', async () => {
    // Arrange
    const many = Array.from({ length: TYPES_PER_PAGE + 2 }, (_, index) =>
      anAgentType({
        id: `type-${index}`,
        title: `Type ${index}`,
        ...(index === 3 ? { skills: ['review'] } : {}),
      }),
    );
    const { user } = renderWithOffice(<Section />, { snapshot: aSnapshot({ agentTypes: many }) });
    const titles = () =>
      screen
        .queryAllByRole('heading')
        .map((title) => title.textContent)
        .filter((title) => title?.startsWith('Type'));
    const filter = screen.getByRole('searchbox', { name: 'Filter agent types' });

    // Act
    const first = titles().length;
    await user.click(screen.getByRole('button', { name: 'Next' }));
    const second = titles();
    await user.click(screen.getByRole('button', { name: 'Previous' }));
    await user.type(filter, 'REVIEW');
    const bySkill = titles();
    await user.type(filter, 'zzz');

    // Assert
    expect({
      first,
      second,
      bySkill,
      none: screen.getByText('No agent type matches.').textContent,
    }).toEqual({
      first: TYPES_PER_PAGE,
      second: ['Type 10', 'Type 11'],
      bySkill: ['Type 3'],
      none: 'No agent type matches.',
    });
  });

  describe('a floor’s library', () => {
    const floors = [aFloor(), aFloor({ id: 'floor-2', name: 'billing', path: '/work/billing' })];

    it('shows the current floor’s library, marking its own types', () => {
      // Act
      renderWithOffice(<Section />, {
        snapshot: aSnapshot({
          floors,
          agentTypes: [
            anAgentType(),
            anAgentType({ id: 'mine', title: 'Mine', floorId: 'floor-1' }),
            anAgentType({ id: 'theirs', title: 'Theirs', floorId: 'floor-2' }),
          ],
        }),
      });

      // Assert
      expect({
        types: ['Software Engineer', 'Mine', 'Theirs'].map(
          (title) => screen.queryByRole('generic', { name: title }) !== null,
        ),
        own: within(screen.getByRole('generic', { name: 'Mine' })).getByText('This floor')
          .isConnected,
      }).toEqual({ types: [true, true, false], own: true });
    });

    it('copies a type to another floor', async () => {
      // Arrange
      const { user, client } = renderWithOffice(<Section />, {
        snapshot: aSnapshot({ floors, agentTypes: [anAgentType()] }),
      });

      // Act
      await user.click(screen.getByRole('button', { name: 'Copy to another floor' }));
      const dialog = await screen.findByRole('dialog', {
        name: 'Copy Software Engineer to another floor',
      });
      const choices = within(dialog)
        .getAllByRole('option')
        .map((option) => option.textContent);
      await user.click(within(dialog).getByRole('button', { name: 'Copy' }));

      // Assert
      expect({ choices, commands: acted(client) }).toEqual({
        choices: ['billing'],
        commands: [
          {
            name: 'agentTypes.copy',
            input: { agentTypeId: 'software-engineer', floorId: 'floor-2' },
          },
        ],
      });
    });

    it('offers no copy with one floor, and removes from the office with none', async () => {
      // Arrange
      const one = renderWithOffice(<Section />, {
        snapshot: aSnapshot({ agentTypes: [anAgentType()] }),
      });
      const copy = screen.queryByRole('button', { name: 'Copy to another floor' });
      one.unmount();
      const { user, client } = renderWithOffice(<Section />, {
        snapshot: aSnapshot({ floors: [], agentTypes: [anAgentType()] }),
      });

      // Act
      await user.click(screen.getByRole('button', { name: 'Remove' }));

      // Assert
      expect({ copy, commands: acted(client) }).toEqual({
        copy: null,
        commands: [{ name: 'agentTypes.remove', input: { agentTypeId: 'software-engineer' } }],
      });
    });
  });

  it('tags a registry’s type and offers only to read or copy it', () => {
    // Act
    renderWithOffice(<Section />, {
      snapshot: aSnapshot({
        floors: [aFloor(), aFloor({ id: 'floor-2' })],
        agentTypes: [
          anAgentType({ id: 'synced', title: 'Synced', builtIn: false, registry: 'src-1' }),
        ],
        skillSources: [
          { id: 'src-1', kind: 'git', url: 'https://git.example/team/skills', name: 'Team' },
        ],
      }),
    });

    // Assert
    const card = screen.getByRole('generic', { name: 'Synced' });
    expect({
      tag: within(card).queryByText('From Team') !== null,
      readOnly: within(card).queryByText(/Read-only/) !== null,
      buttons: within(card)
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label')),
    }).toEqual({
      tag: true,
      readOnly: true,
      buttons: ['AGENT.md', 'Copy to another floor'],
    });
  });
});
