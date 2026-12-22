import { Fail } from '@jsfsi-core/ts-crossplatform';
import { createEvent, fireEvent, screen, within } from '@testing-library/react';
import { aSnapshot, aTask } from '../../../../test/fixtures';
import { eventually } from '../../../../test/flush';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import { Composer } from '../drawer/Composer';
import { insertAt, readFile } from './useAttachments';

const png = () => new File(['png bytes'], 'shot.png', { type: 'image/png' });
const txt = (name = 'notes.txt') => new File(['hello'], name, { type: 'text/plain' });

function renderComposer() {
  const task = aTask({ status: 'idle' });
  return renderWithOffice(<Composer task={task} personName="Ada" />, {
    snapshot: aSnapshot({ tasks: [task] }),
  });
}

describe('attachments', () => {
  it('attaches files, putting their labels at the cursor, and sends them with the message', async () => {
    // Arrange
    const { user, client } = renderComposer();
    const box = screen.getByRole<HTMLTextAreaElement>('textbox');
    await user.type(box, 'Compare  please');
    box.setSelectionRange(8, 8);

    // Act
    await user.upload(screen.getByTestId('attach-input'), [png(), txt()]);
    await screen.findByText('shot.png');
    await user.click(screen.getByRole('button', { name: 'Send' }));

    // Assert
    expect({
      commands: client.commands,
      chips: screen.queryByRole('list', { name: 'Attachments' }),
    }).toEqual({
      commands: [
        {
          name: 'tasks.send',
          input: {
            taskId: 'task-1',
            text: 'Compare {image 1} {file 1} please',
            attachments: [
              { name: 'shot.png', mediaType: 'image/png', data: btoa('png bytes') },
              { name: 'notes.txt', mediaType: 'text/plain', data: btoa('hello') },
            ],
          },
        },
      ],
      chips: null,
    });
  });

  it('removes an attachment, taking its label out and renumbering the rest', async () => {
    // Arrange
    const { user } = renderComposer();
    await user.upload(screen.getByTestId('attach-input'), [txt('a.txt'), txt('b.txt')]);
    await screen.findByText('b.txt');

    // Act
    await user.click(screen.getByRole('button', { name: 'Remove a.txt' }));

    // Assert
    expect({
      text: screen.getByRole('textbox'),
      labels: within(screen.getByRole('list', { name: 'Attachments' }))
        .getAllByText(/^\{file \d\}$/)
        .map((e) => e.textContent),
    }).toEqual({
      text: expect.objectContaining({ value: ' {file 1}' }),
      labels: ['{file 1}'],
    });
  });

  it('takes pasted and dropped files, and leaves plain pastes and drags alone', async () => {
    // Arrange
    renderComposer();
    const box = screen.getByRole('textbox');
    const plainPaste = createEvent.paste(box, { clipboardData: { files: [] } });
    const dragText = createEvent.dragOver(box, {
      dataTransfer: { types: ['text/plain'], files: [] },
    });
    const dragFiles = createEvent.dragOver(box, { dataTransfer: { types: ['Files'], files: [] } });

    // Act
    fireEvent(box, plainPaste);
    fireEvent(box, dragText);
    fireEvent(box, dragFiles);
    fireEvent.drop(box, { dataTransfer: { files: [] } });
    fireEvent.paste(box, { clipboardData: { files: [png()] } });
    await screen.findByText('shot.png');
    fireEvent.drop(box, { dataTransfer: { files: [txt()] } });

    // Assert
    expect(await screen.findByText('notes.txt')).toBeInTheDocument();
    expect({
      plainPaste: plainPaste.defaultPrevented,
      dragText: dragText.defaultPrevented,
      dragFiles: dragFiles.defaultPrevented,
      thumbnail: screen
        .getByRole('list', { name: 'Attachments' })
        .querySelector('img')
        ?.getAttribute('src'),
    }).toEqual({
      plainPaste: false,
      dragText: false,
      dragFiles: true,
      thumbnail: `data:image/png;base64,${btoa('png bytes')}`,
    });
  });

  it('opens the file picker from the Attach button, and adds nothing when no file was picked', async () => {
    // Arrange
    const { user } = renderComposer();
    const input = screen.getByTestId<HTMLInputElement>('attach-input');
    const picked: string[] = [];
    input.addEventListener('click', () => picked.push('opened'));

    // Act
    await user.click(screen.getByRole('button', { name: 'Attach files' }));
    fireEvent.change(input, { target: { files: null } });
    fireEvent.change(input, { target: { files: [] } });

    // Assert
    expect({ picked, box: screen.getByRole('textbox') }).toEqual({
      picked: ['opened'],
      box: expect.objectContaining({ value: '' }),
    });
  });

  it('refuses files over the limits, and says why', async () => {
    // Arrange
    const { user } = renderComposer();

    // Act
    await user.upload(
      screen.getByTestId('attach-input'),
      Array.from({ length: 21 }, (_each, index) => txt(`f${index}.txt`)),
    );

    // Assert
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'A message can have at most 20 attachments.',
    );
  });

  it('says so when a file cannot be read', async () => {
    // Arrange
    const { user } = renderComposer();
    const original = FileReader.prototype.readAsDataURL;
    FileReader.prototype.readAsDataURL = function fail(this: FileReader) {
      this.dispatchEvent(new ProgressEvent('error'));
    };

    // Act
    await user.upload(screen.getByTestId('attach-input'), [txt('broken.txt')]);
    FileReader.prototype.readAsDataURL = original;

    // Assert
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not read broken.txt.');
  });

  it('keeps the attachments when the message is refused', async () => {
    // Arrange
    const { user, client } = renderComposer();
    client.commandResults['tasks.send'] = Fail(new OfficeFailure({ name: 'StorageFailure' }));
    await user.upload(screen.getByTestId('attach-input'), [txt()]);
    await screen.findByText('notes.txt');

    // Act
    await user.click(screen.getByRole('button', { name: 'Send' }));

    // Assert
    await eventually(() => expect(client.commands).toHaveLength(1));
    expect(screen.getByText('notes.txt')).toBeInTheDocument();
  });
});

describe('insertAt', () => {
  it.each([
    ['', undefined, '{file 1}'],
    ['Look', undefined, 'Look {file 1}'],
    ['Look here', 4, 'Look {file 1} here'],
    ['Look ', 5, 'Look {file 1}'],
    ['xy', 1, 'x {file 1} y'],
  ])('puts the label in %j at %s', (text, position, expected) => {
    // Act
    const result = insertAt(text, position, '{file 1}');

    // Assert
    expect(result).toBe(expected);
  });
});

describe('readFile', () => {
  it('names a pasted image that has no name', async () => {
    // Act
    const read = await readFile(new File(['x'], '', { type: 'image/png' }));

    // Assert
    expect(read?.name).toBe('pasted');
  });
});
