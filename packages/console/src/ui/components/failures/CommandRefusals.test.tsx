import { Fail } from '@jsfsi-core/ts-crossplatform';
import { useInjection } from '@jsfsi-core/ts-react';
import { act, screen } from '@testing-library/react';
import { toast } from 'sonner';

import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { eventually, flushPromises } from '../../../../test/flush';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { Toaster } from '../primitives/sonner';

/** The office's commands and the notices; the refusals are heard by what every screen is rendered in. */
function Commands() {
  const office = useInjection(OfficeStore);
  return (
    <>
      <Toaster />
      <button type="button" onClick={() => void office.run('floors.close', { floorId: 'floor-1' })}>
        Close
      </button>
      {['app-1', 'app-2'].map((appId) => (
        <button key={appId} type="button" onClick={() => void office.run('apps.remove', { appId })}>
          {appId}
        </button>
      ))}
    </>
  );
}

const refusing = (message: string) =>
  Fail(new OfficeFailure({ name: 'InvalidAppFailure', message }));

describe('CommandRefusals', () => {
  afterEach(() =>
    act(() => {
      toast.dismiss();
    }),
  );

  describe('Behavior', () => {
    it('stays quiet when the office does what was asked', async () => {
      // Arrange
      const error = vi.spyOn(toast, 'error');
      const { user, client } = renderWithOffice(<Commands />);

      // Act
      await user.click(screen.getByRole('button', { name: 'Close' }));
      await flushPromises();

      // Assert
      expect({ commands: client.commands, notices: error.mock.calls }).toEqual({
        commands: [{ name: 'floors.close', input: { floorId: 'floor-1' } }],
        notices: [],
      });
      error.mockRestore();
    });
  });

  describe('Error handling', () => {
    it('tells the reader, in their words, when the office refuses a command', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      client.commandResults['floors.close'] = Fail(
        new OfficeFailure({ name: 'FloorNotFoundFailure' }),
      );
      const { user } = renderWithOffice(<Commands />, { client });

      // Act
      await user.click(screen.getByRole('button', { name: 'Close' }));

      // Assert
      expect(await screen.findByText('That floor is gone.')).toBeInTheDocument();
    });

    it('leaves one notice for a refusal said twice, and one for each app and message', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      client.commandResults['apps.remove'] = refusing('Refresh is running already.');
      const { user } = renderWithOffice(<Commands />, { client });
      const ask = async (appId: string) => {
        await user.click(screen.getByRole('button', { name: appId }));
        await flushPromises();
      };
      // Counted by message: the notices of files that share this worker may still be listed.
      const running = () => screen.queryAllByText('Refresh is running already.').length;
      const lead = () => screen.queryAllByText('Say what the lead should do.').length;

      // Act
      await ask('app-1');
      await ask('app-1');
      await eventually(() => expect(running()).toBe(1));
      const repeated = running();
      await ask('app-2');
      await eventually(() => expect(running()).toBe(2));
      client.commandResults['apps.remove'] = refusing('Say what the lead should do.');
      await ask('app-2');
      await eventually(() => expect(lead()).toBe(1));

      // Assert
      expect({ repeated, both: running(), other: lead() }).toEqual({
        repeated: 1,
        both: 2,
        other: 1,
      });
    });
  });
});
