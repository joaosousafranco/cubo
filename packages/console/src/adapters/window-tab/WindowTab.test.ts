import { WindowTab } from './WindowTab';

function focused(element: HTMLElement): boolean {
  document.body.append(element);
  element.focus();
  const typing = new WindowTab(document, { reload: () => {} }).typing();
  element.remove();
  return typing;
}

describe('WindowTab', () => {
  it('tells when the person is writing in a box, and not when a button, a choice or nothing has the focus', () => {
    // Arrange
    const editable = document.createElement('div');
    editable.contentEditable = 'true';
    editable.tabIndex = 0;
    Object.defineProperty(editable, 'isContentEditable', { value: true });
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';

    // Act
    const typing = {
      text: focused(document.createElement('input')),
      area: focused(document.createElement('textarea')),
      editable: focused(editable),
      checkbox: focused(checkbox),
      button: focused(document.createElement('button')),
      nothing: new WindowTab(document, { reload: () => {} }).typing(),
    };

    // Assert
    expect(typing).toEqual({
      text: true,
      area: true,
      editable: true,
      checkbox: false,
      button: false,
      nothing: false,
    });
  });

  it('reads the build the page names, and none when it names none', () => {
    // Arrange
    const meta = document.createElement('meta');
    meta.name = 'cubo-build';
    const tab = new WindowTab(document, { reload: () => {} });

    // Act
    const none = tab.loadedBuild();
    document.head.append(meta);
    const empty = tab.loadedBuild();
    meta.content = 'build-1';
    const named = tab.loadedBuild();
    meta.remove();

    // Assert
    expect({ none, empty, named }).toEqual({ none: undefined, empty: undefined, named: 'build-1' });
  });

  it('tells when a dialog is open', () => {
    // Arrange
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    const tab = new WindowTab(document, { reload: () => {} });

    // Act
    const closed = tab.dialogOpen();
    document.body.append(dialog);
    const open = tab.dialogOpen();
    dialog.remove();

    // Assert
    expect({ closed, open }).toEqual({ closed: false, open: true });
  });

  it('reloads the page', () => {
    // Arrange
    const location = { reload: vi.fn() };

    // Act
    new WindowTab(document, location).reload();

    // Assert
    expect(location.reload).toHaveBeenCalledOnce();
  });
});
