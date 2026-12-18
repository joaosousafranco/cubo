import { act, render, screen } from '@testing-library/react';

import { aFloor, aSnapshot } from '../../../../test/fixtures';
import { CHAT_SUGGESTION_KEY } from '../../../../test/kept-keys';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { useChatSuggestion, useChatSuggestionActions } from './ChatSuggestion';
import { readEndedSuggestions } from './ChatSuggestionStore';

const empty = aSnapshot({ staff: [] });
const keptRaw = () => localStorage.getItem(CHAT_SUGGESTION_KEY);
const writesOfEnded = (setItem: { mock: { calls: unknown[][] } }) =>
  setItem.mock.calls.filter(([key]) => key === CHAT_SUGGESTION_KEY).length;

function Ended() {
  const { ended } = useChatSuggestion();
  return <output aria-label="ended">{ended.join(',')}</output>;
}

const renders = { actions: 0 };

function ActionsOnly() {
  const actions = useChatSuggestionActions();
  renders.actions += 1;
  return (
    <>
      <button type="button" onClick={() => actions.show('floor-1')}>
        show
      </button>
      <button type="button" onClick={actions.requestFocus}>
        focus
      </button>
      <button type="button" onClick={() => actions.end('floor-1')}>
        end
      </button>
    </>
  );
}

describe('ChatSuggestionProvider', () => {
  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    renders.actions = 0;
  });

  it('forgets a deleted floor in storage', () => {
    // Arrange
    localStorage.setItem(CHAT_SUGGESTION_KEY, JSON.stringify(['floor-1', 'deleted']));

    // Act
    renderWithOffice(<Ended />, { snapshot: empty });

    // Assert
    expect({
      kept: readEndedSuggestions(localStorage.getItem(CHAT_SUGGESTION_KEY)),
      shown: screen.getByLabelText('ended').textContent,
    }).toEqual({
      kept: ['floor-1'],
      shown: 'floor-1',
    });
  });

  it('forgets a floor deleted while the office is open', () => {
    // Arrange
    localStorage.setItem(CHAT_SUGGESTION_KEY, JSON.stringify(['floor-1', 'floor-2']));
    const twoFloors = aSnapshot({
      staff: [],
      floors: [aFloor(), aFloor({ id: 'floor-2', name: 'billing' })],
    });
    const { client } = renderWithOffice(<Ended />, { snapshot: twoFloors });
    const before = readEndedSuggestions(localStorage.getItem(CHAT_SUGGESTION_KEY));

    // Act
    act(() => client.emit({ type: 'snapshot', snapshot: empty }));

    // Assert
    expect({
      before,
      after: readEndedSuggestions(localStorage.getItem(CHAT_SUGGESTION_KEY)),
    }).toEqual({
      before: ['floor-1', 'floor-2'],
      after: ['floor-1'],
    });
  });

  it('forgets no floor when a snapshot comes with no floors at all', () => {
    // Arrange
    localStorage.setItem(CHAT_SUGGESTION_KEY, JSON.stringify(['floor-1', 'floor-2']));
    const twoFloors = aSnapshot({
      staff: [],
      floors: [aFloor(), aFloor({ id: 'floor-2', name: 'billing' })],
    });
    const { client } = renderWithOffice(<Ended />, { snapshot: twoFloors });

    // Act
    act(() => client.emit({ type: 'snapshot', snapshot: aSnapshot({ staff: [], floors: [] }) }));

    // Assert
    expect({
      kept: readEndedSuggestions(localStorage.getItem(CHAT_SUGGESTION_KEY)),
      shown: screen.getByLabelText('ended').textContent,
    }).toEqual({
      kept: ['floor-1', 'floor-2'],
      shown: 'floor-1,floor-2',
    });
  });

  it('writes nothing while the floors ended stay the same', () => {
    // Arrange
    localStorage.setItem(CHAT_SUGGESTION_KEY, '[ "floor-1" ]');
    const setItem = vi.spyOn(Storage.prototype, 'setItem');

    // Act
    renderWithOffice(<Ended />, { snapshot: aSnapshot() });

    // Assert
    expect({ writes: writesOfEnded(setItem), kept: keptRaw() }).toEqual({
      writes: 0,
      kept: '[ "floor-1" ]',
    });
  });

  it('keeps a floor ended for the visit when the storage refuses to keep it', () => {
    // Arrange
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });

    // Act
    renderWithOffice(<Ended />, { snapshot: aSnapshot() });

    // Assert
    expect({ shown: screen.getByLabelText('ended').textContent, kept: keptRaw() }).toEqual({
      shown: 'floor-1',
      kept: null,
    });
  });

  it('does not render a reader of the actions alone again when the suggestion changes', async () => {
    // Arrange
    const { user } = renderWithOffice(
      <>
        <ActionsOnly />
        <Ended />
      </>,
      { snapshot: empty },
    );
    const before = renders.actions;

    // Act
    await user.click(screen.getByRole('button', { name: 'show' }));
    await user.click(screen.getByRole('button', { name: 'focus' }));
    await user.click(screen.getByRole('button', { name: 'end' }));

    // Assert
    expect({
      renders: renders.actions - before,
      ended: screen.getByLabelText('ended').textContent,
      kept: readEndedSuggestions(localStorage.getItem(CHAT_SUGGESTION_KEY)),
    }).toEqual({ renders: 0, ended: 'floor-1', kept: ['floor-1'] });
  });
});

describe('useChatSuggestionActions', () => {
  it('needs a ChatSuggestionProvider around it', () => {
    // Arrange
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    // Act
    const rendering = () => render(<ActionsOnly />);

    // Assert
    expect(rendering).toThrow('useChatSuggestion needs a ChatSuggestionProvider');
  });
});
