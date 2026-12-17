import {
  CHAT_SUGGESTION_KEY,
  pruned,
  readEndedSuggestions,
  withEnded,
  writeEndedSuggestions,
} from './ChatSuggestionStore';

describe('ChatSuggestionStore', () => {
  afterEach(() => localStorage.clear());

  it('keeps the floors ended under its own key and reads them back', () => {
    // Arrange
    writeEndedSuggestions(localStorage, ['floor-1', 'floor-2']);

    // Act
    const ended = readEndedSuggestions(localStorage);

    // Assert
    expect({ key: CHAT_SUGGESTION_KEY, ended }).toEqual({
      key: 'cubo.chatSuggestionEnded',
      ended: ['floor-1', 'floor-2'],
    });
  });

  it.each([
    ['nothing kept', null, []],
    ['not a list', '{"floor-1":true}', []],
    ['not JSON', '[floor-1', []],
    ['other values and repeats', '["floor-1", 2, null, "floor-1", "floor-2"]', ['floor-1', 'floor-2']],
  ])('reads %s as the sensible floors only', (_, kept, expected) => {
    // Arrange
    if (kept !== null) localStorage.setItem(CHAT_SUGGESTION_KEY, kept);

    // Act
    const ended = readEndedSuggestions(localStorage);

    // Assert
    expect(ended).toEqual(expected);
  });

  it('adds the floors not ended yet, once each', () => {
    // Arrange
    const ended = ['floor-1'];

    // Act
    const next = withEnded(ended, ['floor-2', 'floor-1', 'floor-2']);

    // Assert
    expect(next).toEqual(['floor-1', 'floor-2']);
  });

  it('gives back the very same list when every floor was already ended', () => {
    // Arrange
    const ended = ['floor-1', 'floor-2'];

    // Act
    const next = withEnded(ended, ['floor-2']);

    // Assert
    expect(next).toBe(ended);
  });

  it('drops the floors that no longer exist', () => {
    // Arrange
    const ended = ['floor-1', 'deleted', 'floor-2'];

    // Act
    const next = pruned(ended, ['floor-2', 'floor-1', 'floor-3']);

    // Assert
    expect(next).toEqual(['floor-1', 'floor-2']);
  });

  it('gives back the very same list when every floor ended still exists', () => {
    // Arrange
    const ended = ['floor-1', 'floor-2'];

    // Act
    const next = pruned(ended, ['floor-2', 'floor-1']);

    // Assert
    expect(next).toBe(ended);
  });
});
