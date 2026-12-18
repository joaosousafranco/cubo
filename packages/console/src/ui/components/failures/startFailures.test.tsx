import type { TaskStartView } from '@cubo/contract/contract/OfficeSnapshot';
import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import { useInjection } from '@jsfsi-core/ts-react';
import { screen } from '@testing-library/react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aTask } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { tellStartFailures } from './startFailures';

vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));

function Starter() {
  const office = useInjection(OfficeStore);
  const { t } = useTranslation();
  return (
    <button
      type="button"
      onClick={() =>
        void office
          .startTask({ floorId: 'floor-1', prompt: 'Do it', target: { kind: 'auto' } })
          .then((result) => tellStartFailures(result, t))
      }
    >
      Start
    </button>
  );
}

async function start(result: FakeOfficeClient['startResult']) {
  const client = new FakeOfficeClient();
  client.startResult = result;
  const { user } = renderWithOffice(<Starter />, { client });
  await user.click(screen.getByRole('button', { name: 'Start' }));
  return { error: vi.mocked(toast.error).mock.calls };
}

const started = (overrides: Partial<TaskStartView> = {}): TaskStartView => ({
  task: aTask(),
  outcome: 'assigned',
  staffName: 'Ada',
  also: [],
  notStarted: [],
  ...overrides,
});

describe('tellStartFailures', () => {
  afterEach(() => vi.clearAllMocks());

  describe('Behavior', () => {
    it('says nothing when every task found its person: the office tells that as a notice', async () => {
      // Act
      const toasts = await start(
        Ok(
          started({
            also: [{ task: aTask({ id: 'task-2', agentTypeId: 'tester' }), outcome: 'queued' }],
          }),
        ),
      );

      // Assert
      expect(toasts).toEqual({ error: [] });
    });

    it('says which pieces of the request did not start, and why', async () => {
      // Act
      const toasts = await start(
        Ok(
          started({
            notStarted: [
              { name: 'Tests', failure: { name: 'NoAssigneeFailure', typeTitle: 'Tester' } },
            ],
          }),
        ),
      );

      // Assert
      expect(toasts.error).toEqual([
        [
          '“Tests” did not start',
          {
            description:
              'Nobody on this floor is a Tester, and hiring when everyone is busy is off.',
          },
        ],
      ]);
    });
  });

  describe('Error handling', () => {
    it('says why the task did not start', async () => {
      // Act
      const toasts = await start(
        Fail(new OfficeFailure({ name: 'TriageFailure', message: 'no answer' })),
      );

      // Assert
      expect(toasts.error).toEqual([
        ['The office could not tell which agent type fits this task (no answer). Choose one.'],
      ]);
    });

    it('says nothing about a start the user cancelled', async () => {
      // Act
      const toasts = await start(
        Fail(new OfficeFailure({ name: 'TaskStartCancelledFailure', startId: 's' })),
      );

      // Assert
      expect(toasts).toEqual({ error: [] });
    });
  });
});
