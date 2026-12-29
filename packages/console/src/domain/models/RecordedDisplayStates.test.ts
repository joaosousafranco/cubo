import { Compaction } from '@cubo/contract/kernel/Compaction';
import { TaskStates } from '@cubo/contract/kernel/TaskStates';

import { aSnapshot } from '../../../test/fixtures';
import { delegated, mixedFloor } from '../../../test/recordedSnapshots';
import { Attention } from './Attention';
import { LivingFloor } from './LivingFloor';
import { OfficeSelectors } from './OfficeSelectors';
import { PersonBubbles } from './PersonBubbles';
import { PersonContexts } from './PersonContexts';
import { Review } from './Review';
import { SentenceRules } from './SentenceRules';
import { TaskTree } from './TaskTree';

const selectors = new OfficeSelectors(new TaskStates());
const attention = new Attention(
  selectors,
  new Review(new TaskStates()),
  new SentenceRules(selectors),
);
const livingFloor = new LivingFloor(selectors);
const personBubbles = new PersonBubbles(
  selectors,
  new TaskTree(selectors),
  new PersonContexts(selectors, new Compaction()),
);

/** Long after anyone in the recordings was hired, so no bubble says "new". */
const LATER = Date.parse('2099-01-01T00:00:00.000Z');

/**
 * D7 read by the console from snapshots the server sent on the fake ACP agent: Ada has a packet in Review and a turn the
 * user interrupted, Bea's turn failed and Cy streams; in the other, Grace's part went to Hedy, who works on it.
 */
describe('Display states the console reads from recorded server snapshots', () => {
  const floor = aSnapshot(mixedFloor);
  const floorId = mixedFloor.floors[0]?.id ?? '';
  const person = (name: string) => mixedFloor.staff.find((each) => each.name === name);

  it('rings the bell for the interrupted turn as needs you · a message, and for the failed one as an error', () => {
    // Arrange: the turn the server marked interrupted.
    const interrupted = mixedFloor.tasks.find((task) => task.turnInterrupted);

    // Act
    const decisions = attention.decisions(floor);

    // Assert
    expect(
      decisions.map((decision) => ({
        kind: decision.kind,
        task: 'task' in decision ? decision.task.id : undefined,
        need: decision.kind === 'question' ? decision.display.need : undefined,
      })),
    ).toEqual(
      expect.arrayContaining([
        { kind: 'question', task: interrupted?.id, need: 'message' },
        {
          kind: 'failed',
          task: mixedFloor.tasks.find((task) => task.status === 'failed')?.id,
          need: undefined,
        },
      ]),
    );
    expect(decisions).toHaveLength(2);
    expect(attention.bellOf(decisions)).toEqual({ decisions: 2, tone: 'error' });
    expect(interrupted?.staffId).toBe(person('Ada')?.id);
  });

  it('lists the packet in the bell as ready for review, without ringing for it', () => {
    // Act
    const ready = attention.readyForReview(floor);

    // Assert
    expect(ready.map((task) => task.staffId)).toEqual([person('Ada')?.id]);
  });

  it('ranks Ada’s task that needs you above her packet on her card and bubble', () => {
    // Arrange
    const ada = person('Ada');

    // Act
    const state = selectors.personState(floor, ada?.id ?? '');
    const bubble = ada && personBubbles.personBubble(floor, ada, LATER);

    // Assert
    expect({ state, bubble }).toEqual({
      state: 'needsYou',
      bubble: { tone: 'hand', says: 'needsYou', need: 'message' },
    });
  });

  it('never counts the failed task as working on the floor’s counts or its whiteboard', () => {
    // Act
    const activity = selectors.floorActivity(floor, floorId);
    const rows = livingFloor.whiteboard(floor, floorId).map((row) => row.task.staffId);

    // Assert
    expect({ working: activity.working, needsYou: activity.needsYou }).toEqual({
      working: 1,
      needsYou: 1,
    });
    expect(rows).not.toContain(person('Bea')?.id);
    expect(selectors.personState(floor, person('Bea')?.id ?? '')).toBe('failed');
  });

  it('shows the lead as working with the colleague by name, and the colleague as working', () => {
    // Arrange
    const snapshot = aSnapshot(delegated);
    const grace = delegated.staff.find((each) => each.name === 'Grace');
    const hedy = delegated.staff.find((each) => each.name === 'Hedy');

    // Act
    const leadBubble = grace && personBubbles.personBubble(snapshot, grace, LATER);
    const states = {
      grace: selectors.personState(snapshot, grace?.id ?? ''),
      hedy: selectors.personState(snapshot, hedy?.id ?? ''),
    };

    // Assert
    expect(leadBubble).toEqual({ tone: 'work', says: 'with', name: 'Hedy', more: 0 });
    expect(states).toEqual({ grace: 'working', hedy: 'working' });
  });
});
