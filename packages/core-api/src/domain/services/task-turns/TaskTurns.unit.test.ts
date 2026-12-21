import { mock, Ok } from '@jsfsi-core/ts-crossplatform';

import { aTask } from '../../../../test/builders';
import type { PlaybookRunner } from '../playbook-runner/PlaybookRunner';
import type { ReviewDesk } from '../review-desk/ReviewDesk';
import type { TaskStaffing } from '../task-staffing/TaskStaffing';
import type { TeamworkService } from '../teamwork-service/TeamworkService';
import type { TemporaryStaff } from '../temporary-staff/TemporaryStaff';
import type { TurnReader } from '../turn-reader/TurnReader';
import { TaskTurns } from './TaskTurns';

function setup() {
  const heard: string[] = [];
  let finishReading: () => void = () => undefined;
  const hear = (what: string) => async () => {
    heard.push(what);
  };
  const turns = new TaskTurns(
    mock<TaskStaffing>({ staffWaiting: async () => true }),
    mock<TeamworkService>({ turnEnded: hear('teamwork') }),
    mock<PlaybookRunner>({ turnEnded: hear('playbook') }),
    mock<ReviewDesk>({ turnEnded: hear('review'), finishOnItsOwn: hear('finish') }),
    mock<TurnReader>({
      read: async () => {
        heard.push('read');
        await new Promise<void>((resolve) => (finishReading = resolve));
      },
    }),
    mock<TemporaryStaff>({
      sweep: async () => {
        heard.push('sweep');
        return Ok(undefined);
      },
    }),
  );
  return { turns, heard, finishReading: () => finishReading() };
}

describe('TaskTurns', () => {
  describe('happy path', () => {
    it('staffs a task that waited for the first free person of its type', async () => {
      // Arrange
      const { turns } = setup();

      // Act
      const staffed = await turns.staffWaiting(aTask({ status: 'queued' }));

      // Assert
      expect(staffed).toBe(true);
    });

    it('tells colleagues, the playbook and the review desk, then reads the reply before finishing and sweeping', async () => {
      // Arrange
      const { turns, heard, finishReading } = setup();

      // Act
      await turns.turnEnded(aTask({ status: 'idle' }));
      const beforeReading = [...heard];
      finishReading();
      await turns.settle();

      // Assert
      expect({ beforeReading, heard }).toEqual({
        beforeReading: ['teamwork', 'playbook', 'review', 'read'],
        heard: ['teamwork', 'playbook', 'review', 'read', 'finish', 'sweep'],
      });
    });

    it('has only the review desk make the packet of a turn that ended before a restart', async () => {
      // Arrange
      const { turns, heard } = setup();

      // Act
      await turns.endedBeforeRestart(aTask({ status: 'idle' }));

      // Assert
      expect(heard).toEqual(['review']);
    });

    it('settles at once when no turn is being read', async () => {
      // Arrange
      const { turns, heard } = setup();

      // Act
      await turns.settle();

      // Assert
      expect(heard).toEqual([]);
    });
  });
});
