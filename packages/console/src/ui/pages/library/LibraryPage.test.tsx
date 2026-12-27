import type { OfficeSnapshot, RuleView } from '@cubo/contract/contract/OfficeSnapshot';
import { act, screen, within } from '@testing-library/react';

import { anAgentType, aSnapshot } from '../../../../test/fixtures';
import { locationSpy, renderWithOffice } from '../../../../test/renderWithOffice';
import { settle } from '../../../../test/settle';
import i18n from '../../i18n/i18n';
import { LibraryPage } from './LibraryPage';

function renderPage(overrides: Partial<OfficeSnapshot> = {}, route = '/library') {
  return renderWithOffice(<LibraryPage />, {
    snapshot: aSnapshot(overrides),
    route,
    path: '/library',
  });
}

/** The library's own section tabs, told apart from a section's inner tabs. */
const sections = () => within(screen.getByRole('radiogroup', { name: 'Library sections' }));

describe('LibraryPage', () => {
  it('opens on the playbooks tab, with skills a section next to the agent types and the rules', () => {
    // Act
    renderPage();

    // Assert
    expect({
      title: screen.getByRole('heading', { level: 1 }).textContent,
      add: screen.getByRole('button', { name: 'Add playbook' }).textContent,
      tabs: sections()
        .getAllByRole('radio')
        .map((tab) => tab.textContent),
      skillsTab: sections().getByRole('radio', { name: 'Skills' }).getAttribute('aria-checked'),
    }).toEqual({
      title: 'Library',
      add: 'Add playbook',
      tabs: ['Playbooks', 'Connections', 'Apps', 'Agent types', 'Skills', 'Rules'],
      skillsTab: 'false',
    });
  });

  it.each([
    ['Connections', 'Add connection'],
    ['Apps', 'Install from a folder'],
  ])('switches to the %s section, showing its own add action', async (tab, add) => {
    // Arrange
    const { user } = renderPage();

    // Act
    await user.click(sections().getByRole('radio', { name: tab }));

    // Assert
    expect({
      add: screen.getByRole('button', { name: add }).textContent,
      checked: sections().getByRole('radio', { name: tab }).getAttribute('aria-checked'),
    }).toEqual({ add, checked: 'true' });
  });

  it.each([
    ['/library', ['Write with an agent', 'Add playbook']],
    ['/library?tab=agentTypes', ['Write with an agent', 'Write an AGENT.md', 'New agent type']],
    ['/library?tab=skills', ['Write with an agent', 'Add skill']],
    ['/library?tab=connections', ['Write with an agent', 'Add connection']],
    ['/library?tab=apps', ['Write with an agent', 'Install from a folder']],
  ])(
    'puts the agent first and highlighted on %s, and the manual ways after it',
    async (route, names) => {
      // Act
      renderPage({}, route);
      await settle();

      // Assert
      const buttons = names.map((name) => screen.getByRole('button', { name }));
      expect({
        inOrder: buttons.every(
          (button, index) =>
            index === 0 ||
            (buttons[index - 1]?.compareDocumentPosition(button) ?? 0) &
              Node.DOCUMENT_POSITION_FOLLOWING,
        ),
        outlined: buttons.map((button) => button.className.includes('bg-background')),
      }).toEqual({ inOrder: true, outlined: names.map((_, index) => index > 0) });
    },
  );

  it('highlights writing a guard rail with an agent on the rules section', async () => {
    // Act
    renderPage({}, '/library?tab=rules');

    // Assert
    expect(
      (await screen.findByRole('button', { name: 'Write with an agent' })).className.includes(
        'bg-primary',
      ),
    ).toBe(true);
  });

  it('shows the agent types the office can hire, with the floor’s library', async () => {
    // Arrange
    const { user } = renderPage({ agentTypes: [anAgentType()] });

    // Act
    await user.click(sections().getByRole('radio', { name: 'Agent types' }));

    // Assert
    expect({
      subtitle: screen.getByText(/The library of orders-api/).isConnected,
      type: screen.getByRole('generic', { name: 'Software Engineer' }).isConnected,
      create: screen.getByRole('button', { name: 'New agent type' }).isConnected,
      location: locationSpy.current,
    }).toEqual({ subtitle: true, type: true, create: true, location: '/library?tab=agentTypes' });
  });

  it('shows the office’s agent types when no floor is open', () => {
    // Act
    renderPage({ floors: [], agentTypes: [anAgentType()] }, '/library?tab=agentTypes');

    // Assert
    expect({
      subtitle: screen.getByText(
        'Roles you can hire: each gives its people instructions, on its own harness or the office’s.',
      ).isConnected,
      create: screen.getByRole('button', { name: 'New agent type' }).isConnected,
    }).toEqual({ subtitle: true, create: true });
  });

  it('shows the floor’s rules as a section and counts the floor’s and the office-wide proposed ones on the tab', async () => {
    // Arrange
    const base = {
      kind: 'instruction',
      text: 'Write the test first.',
      builtIn: false,
      createdAt: '2026-12-12T10:00:00.000Z',
    } satisfies Partial<RuleView>;
    const rules: RuleView[] = [
      { ...base, id: 'r1', title: 'Office-wide', suggested: true },
      { ...base, id: 'r2', title: 'This floor', suggested: true, floorId: 'floor-1' },
      { ...base, id: 'r3', title: 'Another floor', suggested: true, floorId: 'floor-9' },
      { ...base, id: 'r4', title: 'Already in force', suggested: false },
    ];
    const { user } = renderPage({ rules });

    // Act
    await user.click(sections().getByRole('radio', { name: /Rules/ }));

    // Assert
    expect({
      tab: sections().getByRole('radio', { name: /Rules/ }).textContent,
      inner: (await screen.findByRole('radiogroup', { name: 'Rules sections' })).isConnected,
      location: locationSpy.current,
    }).toEqual({ tab: 'Rules2', inner: true, location: '/library?tab=rules' });
  });

  it('asks for a floor when the rules section opens with none', () => {
    // Act
    renderPage({ floors: [] }, '/library?tab=rules');

    // Assert
    expect({
      message: screen.getByText('Open a floor to set its rules.').isConnected,
      inner: screen.queryByRole('radiogroup', { name: 'Rules sections' }),
    }).toEqual({ message: true, inner: null });
  });

  it('speaks Portuguese', () => {
    // Arrange
    renderPage();

    // Act
    act(() => {
      void i18n.changeLanguage('pt-PT');
    });

    // Assert
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Biblioteca');
  });
});
