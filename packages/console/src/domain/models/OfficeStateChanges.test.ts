import { aNotice, anAgentEntry, aSnapshot, aTask } from '../../../test/fixtures';
import { INITIAL_STATE, type OfficeState, type StartingTask } from './OfficeState';
import { OfficeStateChanges } from './OfficeStateChanges';
import { SnapshotSharing } from './SnapshotSharing';

describe('OfficeStateChanges', () => {
  const officeStateChanges = new OfficeStateChanges(new SnapshotSharing());

  it('starts connecting with nothing known', () => {
    // Assert
    expect(INITIAL_STATE).toEqual({ connection: 'connecting', transcripts: {}, starting: [] });
  });

  it('records the connection status', () => {
    // Act
    const state = officeStateChanges.withConnection(INITIAL_STATE, 'online');

    // Assert
    expect(state).toEqual({ connection: 'online', transcripts: {}, starting: [] });
  });

  describe('applyServerEvent', () => {
    it('replaces the snapshot', () => {
      // Arrange
      const snapshot = aSnapshot();

      // Act
      const state = officeStateChanges.applyServerEvent(INITIAL_STATE, {
        type: 'snapshot',
        snapshot,
      });

      // Assert
      expect(state).toEqual({ connection: 'connecting', transcripts: {}, snapshot, starting: [] });
    });

    it('updates changed tasks and adds new ones', () => {
      // Arrange
      const before: OfficeState = {
        ...INITIAL_STATE,
        snapshot: aSnapshot({ tasks: [aTask({ id: 'a' }), aTask({ id: 'b' })] }),
      };

      // Act
      const state = officeStateChanges.applyServerEvent(before, {
        type: 'tasks',
        tasks: [aTask({ id: 'b', status: 'idle' }), aTask({ id: 'c' })],
      });

      // Assert
      expect(state.snapshot?.tasks).toEqual([
        aTask({ id: 'a' }),
        aTask({ id: 'b', status: 'idle' }),
        aTask({ id: 'c' }),
      ]);
    });

    it('keeps the state and the unchanged tasks when a snapshot or tasks change nothing', () => {
      // Arrange
      const before: OfficeState = {
        ...INITIAL_STATE,
        snapshot: aSnapshot({ tasks: [aTask({ id: 'a' }), aTask({ id: 'b' })] }),
      };
      const same = structuredClone(before.snapshot!);

      // Act
      const snapshot = officeStateChanges.applyServerEvent(before, {
        type: 'snapshot',
        snapshot: same,
      });
      const tasks = officeStateChanges.applyServerEvent(before, {
        type: 'tasks',
        tasks: same.tasks,
      });
      const renamed = officeStateChanges.applyServerEvent(before, {
        type: 'tasks',
        tasks: [aTask({ id: 'b', title: 'Renamed' })],
      });

      // Assert
      expect(snapshot).toBe(before);
      expect(tasks).toBe(before);
      expect(renamed.snapshot?.tasks[0]).toBe(before.snapshot?.tasks[0]);
      expect(renamed.snapshot?.staff).toBe(before.snapshot?.staff);
    });

    it('ignores task changes before the first snapshot', () => {
      // Act
      const state = officeStateChanges.applyServerEvent(INITIAL_STATE, {
        type: 'tasks',
        tasks: [aTask()],
      });

      // Assert
      expect(state).toBe(INITIAL_STATE);
    });

    it('adds a new notice first, once, and only after the first snapshot', () => {
      // Arrange
      const before: OfficeState = {
        ...INITIAL_STATE,
        snapshot: aSnapshot({ notices: [aNotice()] }),
      };
      const fresh = aNotice(undefined, { id: 'n-2' });

      // Act
      const added = officeStateChanges.applyServerEvent(before, { type: 'notice', notice: fresh });
      const again = officeStateChanges.applyServerEvent(added, { type: 'notice', notice: fresh });
      const early = officeStateChanges.applyServerEvent(INITIAL_STATE, {
        type: 'notice',
        notice: fresh,
      });

      // Assert
      expect({ notices: added.snapshot?.notices, same: again === added, early }).toEqual({
        notices: [fresh, aNotice()],
        same: true,
        early: INITIAL_STATE,
      });
    });

    it('merges entries into a followed transcript', () => {
      // Arrange
      const before: OfficeState = {
        ...INITIAL_STATE,
        transcripts: { 'task-1': [anAgentEntry('e1', 'Hel')] },
      };

      // Act
      const state = officeStateChanges.applyServerEvent(before, {
        type: 'transcript',
        taskId: 'task-1',
        entries: [anAgentEntry('e1', 'Hello'), anAgentEntry('e2', 'Done')],
      });

      // Assert
      expect(state.transcripts).toEqual({
        'task-1': [anAgentEntry('e1', 'Hello'), anAgentEntry('e2', 'Done')],
      });
    });

    it('takes a conversation written anew whole, as a rewind left it', () => {
      // Arrange
      const before: OfficeState = {
        ...INITIAL_STATE,
        transcripts: { 'task-1': [anAgentEntry('e1', 'Kept'), anAgentEntry('e2', 'Gone')] },
      };

      // Act
      const state = officeStateChanges.applyServerEvent(before, {
        type: 'transcript',
        taskId: 'task-1',
        entries: [anAgentEntry('e1', 'Kept')],
        replace: true,
      });

      // Assert
      expect(state.transcripts).toEqual({ 'task-1': [anAgentEntry('e1', 'Kept')] });
    });

    it('keeps terminal output out of the state', () => {
      // Act
      const state = officeStateChanges.applyServerEvent(INITIAL_STATE, {
        type: 'terminal',
        tabId: 'tab-1',
        seq: 1,
        data: 'x',
      });

      // Assert
      expect(state).toBe(INITIAL_STATE);
    });

    it('ignores entries of transcripts nobody follows', () => {
      // Act
      const state = officeStateChanges.applyServerEvent(INITIAL_STATE, {
        type: 'transcript',
        taskId: 'task-1',
        entries: [anAgentEntry('e1', 'Hi')],
      });

      // Assert
      expect(state).toBe(INITIAL_STATE);
    });
  });

  describe('transcripts', () => {
    it('follows a transcript with no entries yet', () => {
      // Act
      const state = officeStateChanges.followTranscript(INITIAL_STATE, 'task-1');

      // Assert
      expect(state.transcripts).toEqual({ 'task-1': [] });
    });

    it('keeps a transcript it already follows', () => {
      // Arrange
      const before: OfficeState = {
        ...INITIAL_STATE,
        transcripts: { 'task-1': [anAgentEntry('e1', 'Hi')] },
      };

      // Act
      const state = officeStateChanges.followTranscript(before, 'task-1');

      // Assert
      expect(state).toBe(before);
    });

    it('prefers live entries over the loaded ones', () => {
      // Arrange
      const before: OfficeState = {
        ...INITIAL_STATE,
        transcripts: { 'task-1': [anAgentEntry('e2', 'Hello, live')] },
      };

      // Act
      const state = officeStateChanges.withLoadedTranscript(before, 'task-1', [
        anAgentEntry('e1', 'Start'),
        anAgentEntry('e2', 'Hel'),
      ]);

      // Assert
      expect(state.transcripts).toEqual({
        'task-1': [anAgentEntry('e1', 'Start'), anAgentEntry('e2', 'Hello, live')],
      });
    });

    it('takes a loaded transcript that was not followed', () => {
      // Act
      const state = officeStateChanges.withLoadedTranscript(INITIAL_STATE, 'task-1', [
        anAgentEntry('e1', 'Start'),
      ]);

      // Assert
      expect(state.transcripts).toEqual({ 'task-1': [anAgentEntry('e1', 'Start')] });
    });
  });

  describe('withConnection', () => {
    it('keeps the state when the status did not change', () => {
      // Act
      const state = officeStateChanges.withConnection(INITIAL_STATE, 'connecting');

      // Assert
      expect(state).toBe(INITIAL_STATE);
    });
  });

  describe('starting tasks', () => {
    const start: StartingTask = {
      startId: 'start-1',
      floorId: 'floor-1',
      prompt: 'Do it',
      target: { kind: 'auto' },
      cancelling: false,
    };

    it('adds, cancels and settles a start', () => {
      // Act
      const added = officeStateChanges.withStarting(INITIAL_STATE, start);
      const cancelling = officeStateChanges.withCancelling(added, 'start-1');
      const settled = officeStateChanges.withoutStarting(cancelling, 'start-1');

      // Assert
      expect([added.starting, cancelling.starting, settled.starting]).toEqual([
        [start],
        [{ ...start, cancelling: true }],
        [],
      ]);
    });

    it('cancels only the start asked for', () => {
      // Arrange
      const other = { ...start, startId: 'start-2' };

      // Act
      const state = officeStateChanges.withCancelling(
        officeStateChanges.withStarting(
          officeStateChanges.withStarting(INITIAL_STATE, start),
          other,
        ),
        'start-2',
      );

      // Assert
      expect(state.starting).toEqual([start, { ...other, cancelling: true }]);
    });

    it('keeps the state when cancelling a start that has settled', () => {
      // Act
      const state = officeStateChanges.withCancelling(INITIAL_STATE, 'start-1');

      // Assert
      expect(state).toBe(INITIAL_STATE);
    });
  });
});
