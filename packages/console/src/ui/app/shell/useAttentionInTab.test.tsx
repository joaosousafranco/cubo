import { act } from '@testing-library/react';
import type { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aSnapshot, aTask } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { TAB_ICON, TAB_ICON_ATTENTION, TAB_TITLE, useAttentionInTab } from './useAttentionInTab';

function Probe() {
  useAttentionInTab();
  return null;
}

const asking = (id: string, staffId: string) =>
  aTask({ id, staffId, status: 'idle', needsReply: [{ text: 'Which?', options: [] }] });

const send = (
  client: FakeOfficeClient,
  tasks = [asking('a', 's1'), asking('b', 's2'), asking('c', 's3')],
) => act(() => client.emit({ type: 'snapshot', snapshot: aSnapshot({ tasks }) }));

const icon = () => document.getElementById('favicon')?.getAttribute('href');

describe('useAttentionInTab', () => {
  beforeEach(() => {
    document.head.innerHTML = `<link id="favicon" rel="icon" href="${TAB_ICON}" />`;
    document.title = TAB_TITLE;
  });

  it('keeps the plain title and icon while nobody needs you', () => {
    // Act
    renderWithOffice(<Probe />, { snapshot: aSnapshot({ tasks: [] }) });

    // Assert
    expect({ title: document.title, icon: icon() }).toEqual({ title: 'Cubo', icon: TAB_ICON });
  });

  it('counts the people needing you in the title and puts the dot on the icon, then restores both', () => {
    // Arrange
    const { client } = renderWithOffice(<Probe />, { snapshot: aSnapshot({ tasks: [] }) });

    // Act
    send(client);
    const needing = { title: document.title, icon: icon() };
    send(client, []);

    // Assert
    expect(needing).toEqual({ title: 'Cubo (3)', icon: TAB_ICON_ATTENTION });
    expect({ title: document.title, icon: icon() }).toEqual({ title: 'Cubo', icon: TAB_ICON });
  });

  it('restores the title and icon on unmount, and copes with a page without the icon link', () => {
    // Arrange
    const { unmount } = renderWithOffice(<Probe />, {
      snapshot: aSnapshot({ tasks: [asking('a', 's1')] }),
    });
    const during = document.title;
    document.head.innerHTML = '';

    // Act
    unmount();

    // Assert
    expect({ during, after: document.title }).toEqual({ during: 'Cubo (1)', after: 'Cubo' });
  });
});
