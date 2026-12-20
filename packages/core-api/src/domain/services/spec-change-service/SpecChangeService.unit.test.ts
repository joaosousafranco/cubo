import type { ScenarioMark } from '@cubo/contract/kernel/Spec';
import { aFloor, aTask } from '../../../../test/builders';
import { testOffice } from '../../../../test/TestOffice';
import { TEST_NOW } from '../../../../test/TestSystem';
import { InvalidSpecChangeFailure } from '../../models/InvalidSpecChangeFailure';
import type { SpecCapability } from '../../models/SpecCapability';
import type { SpecChange } from '../../models/SpecChange';
import { StorageFailure } from '../../models/StorageFailure';

const PAY = {
  id: 'req-pay',
  title: 'Pay by card',
  statement: 'A buyer pays with a card.',
  scenarios: [
    { id: 'scn-valid', when: 'the card is valid', then: 'the order is paid' },
    { id: 'scn-declined', when: 'the card is declined', then: 'the buyer is told' },
  ],
};

const CHECKOUT: SpecCapability = {
  id: 'cap-checkout',
  floorId: 'floor-1',
  name: 'Checkout',
  description: 'Paying for an order.',
  requirements: [PAY],
  kept: true,
  source: { kind: 'you' },
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

const LATER = '2026-12-21T10:00:00.000Z';

const CHANGE_PAY = {
  kind: 'change',
  requirement: 'req-pay',
  statement: 'A buyer pays with a card or a wallet.',
} as const;

const mark = (scenarioId: string, outcome: ScenarioMark['outcome'] = 'verified') => ({
  scenarioId,
  outcome,
  evidence: 'pay.test passes',
  by: 'Ada',
  taskId: 'task-2',
});

async function office(specChanges: SpecChange[] = []) {
  const built = testOffice({
    spec: [CHECKOUT],
    specChanges,
    floors: [aFloor(), aFloor({ id: 'floor-2', path: '/work/other' })],
  });
  await built.spec.load();
  await built.specChanges.load();
  return built;
}

describe('SpecChangeService', () => {
  describe('#load', () => {
    describe('error handling', () => {
      it('answers why the intended changes could not be read', async () => {
        // Arrange
        const built = testOffice({});
        built.specChangeRecords.failOn('list', new StorageFailure('disk'));

        // Act
        const [, failure] = await built.specChanges.load();

        // Assert
        expect(failure).toEqual(new StorageFailure('disk'));
      });
    });
  });

  describe('#intend', () => {
    describe('happy path', () => {
      it("keeps a top-level task's intended change by the task's id, in the repository, and tells the windows", async () => {
        // Arrange
        const built = await office();

        // Act
        const [change] = await built.specChanges.intend(aTask(), [CHANGE_PAY]);

        // Assert
        const expected: SpecChange = {
          id: 'task-1',
          floorId: 'floor-1',
          deltas: [
            {
              id: 'dlt-1',
              kind: 'change',
              capabilityId: 'cap-checkout',
              requirementId: 'req-pay',
              title: PAY.title,
              statement: 'A buyer pays with a card or a wallet.',
              scenarios: PAY.scenarios,
              base: PAY,
            },
          ],
          marks: [],
          createdAt: TEST_NOW,
          updatedAt: TEST_NOW,
        };
        expect({
          change,
          of: built.specChanges.of('task-1'),
          stored: built.specChangeRecords.all(),
          changed: built.events.ofType('office.changed').length,
        }).toEqual({ change: expected, of: expected, stored: [expected], changed: 1 });
      });

      it('replacing the change drops the marks of reworded and dropped scenarios and clears the picks', async () => {
        // Arrange
        const built = await office();
        await built.specChanges.intend(aTask(), [
          {
            ...CHANGE_PAY,
            scenarios: [...PAY.scenarios, { when: 'a coupon is used', then: 'it is taken off' }],
          },
        ]);
        await built.specChanges.verify('task-1', mark('scn-valid'));
        await built.specChanges.verify('task-1', mark('scn-1'));
        const marked = built.specChanges.of('task-1');
        await built.specChangeRecords.save({ ...marked!, picks: { 'dlt-1': 'apply' } });
        await built.specChanges.load();
        built.clock.set(LATER);

        // Act
        const [change] = await built.specChanges.intend(aTask(), [
          {
            ...CHANGE_PAY,
            scenarios: [
              { id: 'scn-valid', when: 'the card is valid', then: 'the order is paid at once' },
              { id: 'scn-declined', when: 'the card is declined', then: 'the buyer is told' },
            ],
          },
        ]);

        // Assert
        expect({
          scenarios: change?.deltas.flatMap((delta) =>
            delta.kind === 'remove' ? [] : delta.scenarios.map((scenario) => scenario.id),
          ),
          marks: change?.marks,
          picks: change?.picks,
          createdAt: change?.createdAt,
          updatedAt: change?.updatedAt,
        }).toEqual({
          scenarios: ['scn-valid', 'scn-declined'],
          marks: [],
          picks: undefined,
          createdAt: TEST_NOW,
          updatedAt: LATER,
        });
      });

      it('replacing the change keeps the mark of a scenario whose words did not change', async () => {
        // Arrange
        const built = await office();
        await built.specChanges.intend(aTask(), [CHANGE_PAY]);
        await built.specChanges.verify('task-1', mark('scn-declined'));
        built.clock.set(LATER);

        // Act
        const [change] = await built.specChanges.intend(aTask(), [
          { ...CHANGE_PAY, title: 'Pay', scenarios: [PAY.scenarios[1]!] },
        ]);

        // Assert
        expect(change?.marks).toEqual([{ ...mark('scn-declined'), at: TEST_NOW }]);
      });

      it('a change replaced after its plan was approved says so, and approving again clears it', async () => {
        // Arrange
        const built = await office();
        await built.specChanges.intend(aTask(), [CHANGE_PAY]);
        await built.specChanges.approved(aTask());

        // Act
        const [replaced] = await built.specChanges.intend(aTask(), [
          { ...CHANGE_PAY, title: 'Pay' },
        ]);
        built.clock.set(LATER);
        await built.specChanges.approved(aTask());

        // Assert
        expect({
          replaced: {
            approvedAt: replaced?.approvedAt,
            changedAfterApproval: replaced?.changedAfterApproval,
          },
          again: built.specChanges.of('task-1'),
        }).toEqual({
          replaced: { approvedAt: TEST_NOW, changedAfterApproval: true },
          again: expect.not.objectContaining({ changedAfterApproval: true }),
        });
        expect(built.specChanges.of('task-1')?.approvedAt).toBe(LATER);
      });
    });

    describe('error handling', () => {
      it("refuses a helper's task or the director's desk", async () => {
        // Arrange
        const built = await office();

        // Act
        const [, helper] = await built.specChanges.intend(aTask({ parentTaskId: 'task-0' }), [
          CHANGE_PAY,
        ]);
        const [, desk] = await built.specChanges.intend(aTask({ desk: true }), [CHANGE_PAY]);

        // Assert
        const refused = new InvalidSpecChangeFailure(
          "Only a top-level task records an intended change to the floor's spec.",
        );
        expect({ helper, desk, stored: built.specChangeRecords.all() }).toEqual({
          helper: refused,
          desk: refused,
          stored: [],
        });
      });

      it('refuses deltas that cannot be read', async () => {
        // Arrange
        const built = await office();

        // Act
        const [, failure] = await built.specChanges.intend(aTask(), [
          { kind: 'remove', requirement: 'req-none', why: 'Gone.' },
        ]);

        // Assert
        expect(failure).toBeInstanceOf(InvalidSpecChangeFailure);
      });

      it('answers why the change could not be kept, and keeps none in memory', async () => {
        // Arrange
        const built = await office();
        built.specChangeRecords.failOn('save', new StorageFailure('disk'));

        // Act
        const [, failure] = await built.specChanges.intend(aTask(), [CHANGE_PAY]);

        // Assert
        expect({ failure, of: built.specChanges.of('task-1') }).toEqual({
          failure: new StorageFailure('disk'),
          of: undefined,
        });
      });
    });
  });

  describe('#verify', () => {
    describe('happy path', () => {
      it("keeps only a scenario's latest mark, dated", async () => {
        // Arrange
        const built = await office();
        await built.specChanges.intend(aTask(), [CHANGE_PAY]);
        await built.specChanges.verify('task-1', mark('scn-valid'));
        built.clock.set(LATER);

        // Act
        const [change] = await built.specChanges.verify('task-1', mark('scn-valid', 'failed'));

        // Assert
        expect(change?.marks).toEqual([{ ...mark('scn-valid', 'failed'), at: LATER }]);
      });
    });

    describe('error handling', () => {
      it('refuses a task with no intended change', async () => {
        // Arrange
        const built = await office();

        // Act
        const [, failure] = await built.specChanges.verify('task-9', mark('scn-valid'));

        // Assert
        expect(failure).toEqual(
          new InvalidSpecChangeFailure('Task task-9 has no intended change to check.'),
        );
      });

      it('refuses a scenario the change does not have', async () => {
        // Arrange
        const built = await office();
        await built.specChanges.intend(aTask(), [CHANGE_PAY]);

        // Act
        const [, failure] = await built.specChanges.verify('task-1', mark('scn-none'));

        // Assert
        expect(failure).toBeInstanceOf(InvalidSpecChangeFailure);
      });

      it('answers why the mark could not be kept', async () => {
        // Arrange
        const built = await office();
        await built.specChanges.intend(aTask(), [CHANGE_PAY]);
        built.specChangeRecords.failOn('save', new StorageFailure('disk'));

        // Act
        const [, failure] = await built.specChanges.verify('task-1', mark('scn-valid'));

        // Assert
        expect({ failure, marks: built.specChanges.of('task-1')?.marks }).toEqual({
          failure: new StorageFailure('disk'),
          marks: [],
        });
      });
    });
  });

  describe('#approved', () => {
    describe('happy path', () => {
      it('records an empty change for a top-level task that intends none yet', async () => {
        // Arrange
        const built = await office();

        // Act
        await built.specChanges.approved(aTask());

        // Assert
        expect(built.specChanges.of('task-1')).toEqual({
          id: 'task-1',
          floorId: 'floor-1',
          deltas: [],
          marks: [],
          approvedAt: TEST_NOW,
          createdAt: TEST_NOW,
          updatedAt: TEST_NOW,
        });
      });

      it("leaves a helper's task and the director's desk without one", async () => {
        // Arrange
        const built = await office();

        // Act
        await built.specChanges.approved(aTask({ parentTaskId: 'task-0' }));
        await built.specChanges.approved(aTask({ desk: true }));

        // Assert
        expect(built.specChangeRecords.all()).toEqual([]);
      });
    });
  });

  describe('#discard', () => {
    describe('happy path', () => {
      it('removes the record from memory and the repository, and tells the windows', async () => {
        // Arrange
        const built = await office();
        await built.specChanges.intend(aTask(), [CHANGE_PAY]);

        // Act
        await built.specChanges.discard('task-1');

        // Assert
        expect({
          of: built.specChanges.of('task-1'),
          stored: built.specChangeRecords.all(),
          changed: built.events.ofType('office.changed').length,
        }).toEqual({ of: undefined, stored: [], changed: 2 });
      });

      it('does nothing for a task with no record', async () => {
        // Arrange
        const built = await office();

        // Act
        await built.specChanges.discard('task-9');

        // Assert
        expect(built.events.ofType('office.changed')).toEqual([]);
      });
    });

    describe('error handling', () => {
      it('drops the record from memory even when the repository cannot remove it, so it is never applied', async () => {
        // Arrange
        const built = await office();
        await built.specChanges.intend(aTask(), [CHANGE_PAY]);
        built.specChangeRecords.failOn('remove', new StorageFailure('disk'));

        // Act
        await built.specChanges.discard('task-1');

        // Assert
        expect(built.specChanges.of('task-1')).toBeUndefined();
      });
    });
  });

  describe('#views', () => {
    describe('happy path', () => {
      it('shows each change by its task, with the deltas the spec moved past', async () => {
        // Arrange
        const built = await office();
        await built.specChanges.intend(aTask(), [CHANGE_PAY]);
        await built.spec.updateRequirement('cap-checkout', 'req-pay', { title: 'Pay' });

        // Act
        const views = built.specChanges.views();

        // Assert
        expect(views).toEqual([
          {
            taskId: 'task-1',
            floorId: 'floor-1',
            deltas: [expect.objectContaining({ id: 'dlt-1' })],
            marks: [],
            outdated: ['dlt-1'],
            updatedAt: TEST_NOW,
          },
        ]);
      });
    });
  });

  describe('#removeFloor', () => {
    describe('happy path', () => {
      it("drops the floor's changes from memory and keeps the other floors'", async () => {
        // Arrange
        const built = await office();
        await built.specChanges.intend(aTask(), [CHANGE_PAY]);
        await built.specChanges.approved(aTask({ id: 'task-2', floorId: 'floor-2' }));

        // Act
        await built.specChanges.removeFloor('floor-1');

        // Assert
        expect(built.specChanges.views().map((view) => view.taskId)).toEqual(['task-2']);
      });
    });
  });
});
