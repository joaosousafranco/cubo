import type { ScenarioMark } from '@cubo/contract/kernel/Spec';
import { Ok } from '@jsfsi-core/ts-crossplatform';
import { aFloor, aTask } from '../../../../test/builders';
import { testOffice } from '../../../../test/TestOffice';
import { TEST_NOW } from '../../../../test/TestSystem';
import { InvalidSpecChangeFailure } from '../../models/InvalidSpecChangeFailure';
import type { SpecCapability } from '../../models/SpecCapability';
import type { SpecChange } from '../../models/SpecChange';
import { SpecPicksNeededFailure } from '../../models/SpecPicksNeededFailure';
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

const ADD_RECEIPT = {
  kind: 'add',
  capability: 'cap-checkout',
  title: 'Receipt',
  statement: 'A receipt is sent.',
  scenarios: [{ when: 'the order is paid', then: 'a receipt is sent' }],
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

  describe('#pick', () => {
    describe('happy path', () => {
      it('keeps the picks of a change, those picked before too, in memory and the repository', async () => {
        // Arrange
        const built = await office();
        await built.specChanges.intend(aTask(), [CHANGE_PAY, ADD_RECEIPT]);
        await built.spec.updateRequirement('cap-checkout', 'req-pay', { title: 'Pay' });
        await built.specChanges.pick('task-1', { 'dlt-1': 'apply' });

        // Act
        const result = await built.specChanges.pick('task-1', { 'dlt-2': 'skip', 'dlt-9': 'skip' });

        // Assert
        const picks = { 'dlt-1': 'apply', 'dlt-2': 'skip' };
        expect({
          result,
          picks: built.specChanges.of('task-1')?.picks,
          stored: built.specChangeRecords.all()[0]?.picks,
        }).toEqual({ result: Ok(undefined), picks, stored: picks });
      });

      it('needs no pick for a change the spec did not move past, or a task without one, and keeps nothing', async () => {
        // Arrange
        const built = await office();
        await built.specChanges.intend(aTask(), [CHANGE_PAY]);
        const changed = built.events.ofType('office.changed').length;

        // Act
        const results = [
          await built.specChanges.pick('task-1', {}),
          await built.specChanges.pick('task-9', { 'dlt-1': 'skip' }),
        ];

        // Assert
        expect({
          results,
          picks: built.specChanges.of('task-1')?.picks,
          changed: built.events.ofType('office.changed').length,
        }).toEqual({ results: [Ok(undefined), Ok(undefined)], picks: undefined, changed });
      });
    });

    describe('error handling', () => {
      it('refuses while a delta the spec moved past has no pick', async () => {
        // Arrange
        const built = await office();
        await built.specChanges.intend(aTask(), [CHANGE_PAY]);
        await built.spec.updateRequirement('cap-checkout', 'req-pay', { title: 'Pay' });

        // Act
        const [, failure] = await built.specChanges.pick('task-1', { 'dlt-9': 'apply' });

        // Assert
        expect({ failure, picks: built.specChanges.of('task-1')?.picks }).toEqual({
          failure: new SpecPicksNeededFailure('task-1', 1),
          picks: undefined,
        });
      });

      it('keeps the picks in memory when the repository cannot save them', async () => {
        // Arrange
        const built = await office();
        await built.specChanges.intend(aTask(), [CHANGE_PAY]);
        built.specChangeRecords.failOn('save', new StorageFailure('disk'));

        // Act
        const result = await built.specChanges.pick('task-1', { 'dlt-1': 'skip' });

        // Assert
        expect({ result, picks: built.specChanges.of('task-1')?.picks }).toEqual({
          result: Ok(undefined),
          picks: { 'dlt-1': 'skip' },
        });
      });
    });
  });

  describe('#apply', () => {
    describe('happy path', () => {
      it('writes the change into the spec once, removing its record, and tells the user', async () => {
        // Arrange
        const built = await office();
        await built.specChanges.intend(aTask(), [CHANGE_PAY, ADD_RECEIPT]);

        // Act
        const [first, second] = await Promise.all([
          built.specChanges.apply(aTask({ status: 'idle' }), true),
          built.specChanges.apply(aTask({ status: 'idle' }), true),
        ]);

        // Assert
        expect({
          first,
          second,
          of: built.specChanges.of('task-1'),
          stored: built.specChangeRecords.all(),
          requirements: built.spec.kept('floor-1')[0]?.requirements.map((r) => r.title),
          notices: built.events.ofType('notice').map((event) => event.notice),
        }).toEqual({
          first: { applied: ['Pay by card', 'Receipt'], skipped: [] },
          second: undefined,
          of: undefined,
          stored: [],
          requirements: ['Pay by card', 'Receipt'],
          notices: [
            {
              kind: 'specApplied',
              taskId: 'task-1',
              title: 'Fix the bug',
              floorId: 'floor-1',
              staffId: 'staff-1',
              applied: ['Pay by card', 'Receipt'],
              skipped: [],
              more: 0,
            },
          ],
        });
      });

      it('applies with the picks kept, and a task of nobody’s yet names nobody', async () => {
        // Arrange
        const built = await office();
        await built.specChanges.intend(aTask(), [CHANGE_PAY, ADD_RECEIPT]);
        await built.spec.updateRequirement('cap-checkout', 'req-pay', { title: 'Pay' });
        await built.specChanges.pick('task-1', { 'dlt-1': 'skip' });

        // Act
        const applied = await built.specChanges.apply(
          aTask({ status: 'idle', staffId: undefined }),
          true,
        );

        // Assert
        expect({ applied, notice: built.events.ofType('notice')[0]?.notice }).toEqual({
          applied: { applied: ['Receipt'], skipped: ['Pay by card'] },
          notice: {
            kind: 'specApplied',
            taskId: 'task-1',
            title: 'Fix the bug',
            floorId: 'floor-1',
            applied: ['Receipt'],
            skipped: ['Pay by card'],
            more: 0,
          },
        });
      });

      it('names at most ten requirements in each list, and counts the rest', async () => {
        // Arrange
        const built = await office();
        const adds = Array.from({ length: 12 }, (_, i) => ({ ...ADD_RECEIPT, title: `R${i}` }));
        await built.specChanges.intend(aTask(), [CHANGE_PAY, ...adds]);
        await built.spec.updateRequirement('cap-checkout', 'req-pay', { title: 'Pay' });
        await built.specChanges.pick('task-1', { 'dlt-1': 'skip' });

        // Act
        await built.specChanges.apply(aTask({ status: 'idle' }), true);

        // Assert
        expect(built.events.ofType('notice')[0]?.notice).toEqual(
          expect.objectContaining({
            applied: adds.slice(0, 10).map((add) => add.title),
            skipped: ['Pay by card'],
            more: 2,
          }),
        );
      });

      it('tells nobody when asked not to, or when the change had nothing to write', async () => {
        // Arrange
        const built = await office();
        await built.specChanges.intend(aTask(), [CHANGE_PAY]);
        await built.specChanges.approved(aTask({ id: 'task-2' }));

        // Act
        const applied = [
          await built.specChanges.apply(aTask({ status: 'idle' }), false),
          await built.specChanges.apply(aTask({ id: 'task-2', status: 'idle' }), true),
        ];

        // Assert
        expect({ applied, notices: built.events.ofType('notice') }).toEqual({
          applied: [
            { applied: ['Pay by card'], skipped: [] },
            { applied: [], skipped: [] },
          ],
          notices: [],
        });
      });

      it('applies the change of a pull request still followed after its task was closed', async () => {
        // Arrange
        const built = await office();
        await built.specChanges.intend(aTask(), [ADD_RECEIPT]);

        // Act
        const applied = await built.specChanges.apply(
          aTask({ status: 'closed', following: { since: TEST_NOW } }),
          false,
        );

        // Assert
        expect(applied).toEqual({ applied: ['Receipt'], skipped: [] });
      });
    });

    describe('error handling', () => {
      it.each([
        ['closed by hand', { status: 'closed' as const }],
        ['dropped', { status: 'closed' as const, outcome: 'dropped' as const }],
        ['kept as a branch', { status: 'idle' as const, outcome: 'kept' as const }],
      ])(
        'never applies a record left from before for a task %s: it discards it',
        async (_, ended) => {
          // Arrange
          const left: SpecChange = {
            id: 'task-1',
            floorId: 'floor-1',
            deltas: [
              {
                id: 'dlt-1',
                kind: 'remove',
                capabilityId: 'cap-checkout',
                requirementId: 'req-pay',
                why: 'Cards go.',
                base: PAY,
              },
            ],
            marks: [],
            createdAt: TEST_NOW,
            updatedAt: TEST_NOW,
          };
          const built = await office([left]);

          // Act
          const applied = await built.specChanges.apply(aTask(ended), true);

          // Assert
          expect({
            applied,
            spec: built.spec.kept('floor-1'),
            stored: built.specChangeRecords.all(),
            notices: built.events.ofType('notice'),
          }).toEqual({ applied: undefined, spec: [CHECKOUT], stored: [], notices: [] });
        },
      );

      it('applies once even when the record cannot be removed from the repository', async () => {
        // Arrange
        const built = await office();
        await built.specChanges.intend(aTask(), [ADD_RECEIPT]);
        built.specChangeRecords.failOn('remove', new StorageFailure('disk'));

        // Act
        const first = await built.specChanges.apply(aTask({ status: 'idle' }), false);
        const second = await built.specChanges.apply(aTask({ status: 'idle' }), false);

        // Assert
        expect({ first, second }).toEqual({
          first: { applied: ['Receipt'], skipped: [] },
          second: undefined,
        });
      });

      it('answers nothing and tells nobody when the spec cannot be written', async () => {
        // Arrange
        const built = await office();
        await built.specChanges.intend(aTask(), [ADD_RECEIPT]);
        built.specRecords.failOn('save', new StorageFailure('disk'));

        // Act
        const applied = await built.specChanges.apply(aTask({ status: 'idle' }), true);

        // Assert
        expect({ applied, notices: built.events.ofType('notice') }).toEqual({
          applied: undefined,
          notices: [],
        });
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
