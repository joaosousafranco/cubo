import { Fail } from '@jsfsi-core/ts-crossplatform';
import { screen } from '@testing-library/react';
import { toast } from 'sonner';

import { OfficeFailure } from '../../domain/models/OfficeFailure';
import { FakeOfficeClient } from '../../test/FakeOfficeClient';
import { renderWithOffice } from '../../test/renderWithOffice';
import { useCommand, useSnapshot } from './OfficeHooks';

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }));

function FloorCount() {
  return <p>{useSnapshot().floors.length}</p>;
}

function CloseFloor() {
  const run = useCommand();
  return (
    <button type="button" onClick={() => void run('floors.close', { floorId: 'floor-1' })}>
      Close
    </button>
  );
}

describe('useSnapshot', () => {
  it('refuses to render before the office is loaded', () => {
    // Arrange
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});

    // Act
    const rendering = () => renderWithOffice(<FloorCount />, { snapshot: null });

    // Assert
    expect(rendering).toThrow('useSnapshot needs the office to be loaded.');
    quiet.mockRestore();
  });
});

describe('useCommand', () => {
  afterEach(() => vi.clearAllMocks());

  it('tells the reader, in their words, when the office refuses a command', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['floors.close'] = Fail(new OfficeFailure({ name: 'FloorNotFoundFailure' }));
    const { user } = renderWithOffice(<CloseFloor />, { client });

    // Act
    await user.click(screen.getByRole('button', { name: 'Close' }));

    // Assert
    expect(vi.mocked(toast.error).mock.calls).toEqual([['That floor is gone.']]);
  });

  it('stays quiet when the office does what was asked', async () => {
    // Arrange
    const { user, client } = renderWithOffice(<CloseFloor />);

    // Act
    await user.click(screen.getByRole('button', { name: 'Close' }));

    // Assert
    expect({ commands: client.commands, toasts: vi.mocked(toast.error).mock.calls }).toEqual({
      commands: [{ name: 'floors.close', input: { floorId: 'floor-1' } }],
      toasts: [],
    });
  });
});
