import { Fail } from '@jsfsi-core/ts-crossplatform';
import { useInjection } from '@jsfsi-core/ts-react';
import { screen } from '@testing-library/react';
import { toast } from 'sonner';

import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }));

function CloseFloor() {
  const office = useInjection(OfficeStore);
  return (
    <button type="button" onClick={() => void office.run('floors.close', { floorId: 'floor-1' })}>
      Close
    </button>
  );
}

describe('CommandRefusals', () => {
  afterEach(() => vi.clearAllMocks());

  describe('Behavior', () => {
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

  describe('Error handling', () => {
    it('tells the reader, in their words, when the office refuses a command', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      client.commandResults['floors.close'] = Fail(
        new OfficeFailure({ name: 'FloorNotFoundFailure' }),
      );
      const { user } = renderWithOffice(<CloseFloor />, { client });

      // Act
      await user.click(screen.getByRole('button', { name: 'Close' }));

      // Assert
      expect(vi.mocked(toast.error).mock.calls).toEqual([['That floor is gone.']]);
    });
  });
});
