import { CAPABILITY_NAME_MAX, EVIDENCE_MAX, MAX_DELTAS } from '@cubo/contract/kernel/Spec';
import { z } from 'zod';
import { aFloor, aStaffMember, aTask } from '../../../../test/builders';
import { TestModels } from '../../../../test/TestModels';
import { answerOracle, testOffice } from '../../../../test/TestOffice';
import { TEST_NOW } from '../../../../test/TestSystem';
import type { SpecCapability } from '../../../domain/models/SpecCapability';
import type { DeltaInput } from '../../../domain/models/SpecChange';
import { INDEX_MAX } from '../../../domain/models/SpecText';
import { StorageFailure } from '../../../domain/models/StorageFailure';
import { SpecTools } from './SpecTools';

const CHECKOUT: SpecCapability = {
  id: 'cap-1',
  floorId: 'floor-1',
  name: 'Checkout',
  description: 'Paying for an order.',
  requirements: [
    {
      id: 'req-1',
      title: 'Pay by card',
      statement: 'A buyer pays with a card.',
      scenarios: [{ id: 'scn-card', when: 'the card is valid', then: 'the order is paid' }],
    },
  ],
  kept: true,
  source: { kind: 'you' },
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

const PROPOSED: SpecCapability = {
  ...CHECKOUT,
  id: 'cap-2',
  name: 'Wishlist',
  description: 'Saving products for later.',
  requirements: [],
  kept: false,
  source: { kind: 'interview' },
};

const CHECKOUT_TEXT =
  'Checkout\n' +
  'Paying for an order.\n' +
  'req-1 Pay by card: A buyer pays with a card.\n' +
  '  scn-card When the card is valid, then the order is paid';

const models = new TestModels();

const TASKS = [
  aTask({ status: 'working' }),
  aTask({ id: 'task-2', parentTaskId: 'task-1', staffId: 'staff-2', status: 'working' }),
  aTask({ id: 'task-3', desk: true, status: 'working' }),
  aTask({ id: 'task-4', status: 'closed' }),
  aTask({ id: 'task-5', staffId: undefined, status: 'working' }),
];

const ADD_WALLET: DeltaInput = {
  kind: 'add',
  capability: 'Checkout',
  title: 'Pay by wallet',
  statement: 'A buyer pays with a wallet.',
  scenarios: [
    { when: 'the wallet has funds', then: 'the order is paid' },
    { when: 'the wallet is empty', then: 'the payment is refused' },
  ],
};

const REMOVE_CARD: DeltaInput = { kind: 'remove', requirement: 'req-1', why: 'Cards are gone' };

async function setup(spec: SpecCapability[] = [CHECKOUT, PROPOSED], director = false) {
  const built = testOffice({
    tasks: TASKS,
    spec,
    staff: [
      aStaffMember(),
      aStaffMember({ id: 'staff-2', name: 'Tomás' }),
      aStaffMember({ id: 'staff-9', name: 'Dora' }),
    ],
    ...(director ? { floors: [aFloor({ lead: { staffId: 'staff-9', since: TEST_NOW } })] } : {}),
  });
  await built.journal.load();
  await built.spec.load();
  await built.specChanges.load();
  const [read, intend, verify] = new SpecTools(
    built.spec,
    built.journal,
    built.specChanges,
    models.intendedChanges,
    models.specChangeText,
    built.staff,
    models.taskLifecycle,
    built.director,
  ).tools();
  return { built, read: read!, intend: intend!, verify: verify! };
}

describe('SpecTools', () => {
  describe('happy path', () => {
    it('answers the index of the kept capabilities without a capability, never a proposal', async () => {
      // Arrange
      const { read } = await setup();

      // Act
      const replies = [
        await read.call({ taskId: 'task-1' }, {}),
        await read.call({ taskId: 'task-1' }, { capability: '  ' }),
      ];

      // Assert
      const index = {
        text:
          "[Floor spec: what this floor's product does — read a capability with spec_read]\n" +
          '- Checkout: Paying for an order. (1 requirement)',
        isError: false,
      };
      expect(replies).toEqual([index, index]);
    });

    it('says the floor has no spec yet when nothing is kept', async () => {
      // Arrange
      const { read } = await setup([PROPOSED]);

      // Act
      const reply = await read.call({ taskId: 'task-1' }, {});

      // Assert
      expect(reply).toEqual({ text: 'The floor has no spec yet.', isError: false });
    });

    it('answers a kept capability in full by its name in any case, or by its id', async () => {
      // Arrange
      const { read } = await setup();

      // Act
      const replies = [
        await read.call({ taskId: 'task-1' }, { capability: 'checkout' }),
        await read.call({ taskId: 'task-1' }, { capability: 'cap-1' }),
      ];

      // Assert
      expect(replies).toEqual([
        { text: CHECKOUT_TEXT, isError: false },
        { text: CHECKOUT_TEXT, isError: false },
      ]);
    });

    it('describes each field a harness fills in for a delta, a scenario and a mark', async () => {
      // Arrange
      const { intend, verify } = await setup();
      const described = { description: expect.any(String) };

      // Act
      const schemas = [z.toJSONSchema(intend.input), z.toJSONSchema(verify.input)];

      // Assert
      expect(schemas).toEqual([
        expect.objectContaining({
          properties: {
            deltas: expect.objectContaining({
              items: expect.objectContaining({
                properties: expect.objectContaining({
                  title: expect.objectContaining(described),
                  statement: expect.objectContaining(described),
                  scenarios: expect.objectContaining({
                    items: expect.objectContaining({
                      properties: expect.objectContaining({
                        when: expect.objectContaining(described),
                        then: expect.objectContaining(described),
                      }),
                    }),
                  }),
                }),
              }),
            }),
          },
        }),
        expect.objectContaining({
          properties: expect.objectContaining({ outcome: expect.objectContaining(described) }),
        }),
      ]);
    });
  });

  describe('error handling', () => {
    it('refuses a capability the spec does not keep, naming the ones it has', async () => {
      // Arrange
      const { read } = await setup();

      // Act
      const replies = [
        await read.call({ taskId: 'task-1' }, { capability: 'Search' }),
        await read.call({ taskId: 'task-1' }, { capability: 'Wishlist' }),
      ];

      // Assert
      expect(replies).toEqual([
        {
          text: 'The floor\'s spec has no capability "Search". It has: Checkout.',
          isError: true,
        },
        {
          text: 'The floor\'s spec has no capability "Wishlist". It has: Checkout.',
          isError: true,
        },
      ]);
    });

    it(`names at most ${INDEX_MAX} capabilities when it refuses one, by name, and counts the rest`, async () => {
      // Arrange
      const { read } = await setup(
        Array.from({ length: INDEX_MAX + 2 }, (_, index) => ({
          ...CHECKOUT,
          id: `cap-${index}`,
          name: `Capability ${String(index).padStart(2, '0')}`,
        })).reverse(),
      );

      // Act
      const reply = await read.call({ taskId: 'task-1' }, { capability: 'Search' });

      // Assert
      const names = Array.from(
        { length: INDEX_MAX },
        (_, index) => `Capability ${String(index).padStart(2, '0')}`,
      );
      expect(reply).toEqual({
        text: `The floor's spec has no capability "Search". It has: ${names.join(', ')} … and 2 more.`,
        isError: true,
      });
    });

    it('refuses a capability longer than a name can be', async () => {
      // Arrange
      const { read } = await setup();

      // Act
      const reply = await read.call(
        { taskId: 'task-1' },
        { capability: 'c'.repeat(CAPABILITY_NAME_MAX + 1) },
      );

      // Assert
      expect(reply).toEqual({ text: expect.stringContaining('Invalid input'), isError: true });
    });

    it('refuses a capability when the floor keeps none', async () => {
      // Arrange
      const { read } = await setup([]);

      // Act
      const reply = await read.call({ taskId: 'task-1' }, { capability: 'Search' });

      // Assert
      expect(reply).toEqual({
        text: 'The floor\'s spec has no capability "Search": it has none yet.',
        isError: true,
      });
    });

    it('refuses for a task that is gone', async () => {
      // Arrange
      const { read } = await setup();

      // Act
      const reply = await read.call({ taskId: 'gone' }, {});

      // Assert
      expect(reply).toEqual({ text: 'This task is gone.', isError: true });
    });
  });

  describe('spec_intend', () => {
    describe('happy path', () => {
      it("records the lead's intended change and answers what it holds", async () => {
        // Arrange
        const { built, intend } = await setup();

        // Act
        const reply = await intend.call(
          { taskId: 'task-1' },
          { deltas: [ADD_WALLET, REMOVE_CARD] },
        );

        // Assert
        expect({ reply, deltas: built.specChanges.of('task-1')?.deltas.length }).toEqual({
          reply: {
            text:
              'Recorded the intended change: 2 changes, 2 scenarios.\n' +
              '+ Checkout: Pay by wallet\n' +
              '  scn-1 When the wallet has funds, then the order is paid [unmarked]\n' +
              '  scn-2 When the wallet is empty, then the payment is refused [unmarked]\n' +
              '- req-1 Pay by card (Cards are gone)',
            isError: false,
          },
          deltas: 2,
        });
      });

      it("starts the director's check of the change without waiting for it, and answers whatever the check does", async () => {
        // Arrange
        const { built, intend } = await setup();
        const checkChange = vi
          .spyOn(built.director, 'checkChange')
          .mockReturnValueOnce(new Promise<void>(() => undefined))
          .mockRejectedValueOnce(new Error('the check broke'));

        // Act
        const first = await intend.call({ taskId: 'task-1' }, { deltas: [REMOVE_CARD] });
        const second = await intend.call({ taskId: 'task-1' }, { deltas: [ADD_WALLET] });

        // Assert
        expect({
          answered: [first.isError, second.isError],
          checks: checkChange.mock.calls,
        }).toEqual({
          answered: [false, false],
          checks: [
            ['task-1', built.specChanges.of('task-1')?.updatedAt],
            ['task-1', built.specChanges.of('task-1')?.updatedAt],
          ],
        });
      });

      it("asks the director once about two changes recorded while the floor's line was busy: the replaced one gives its turn up", async () => {
        // Arrange
        const { built, intend } = await setup([CHECKOUT], true);
        const blocking = built.lead.answer(built.journal.get('task-1')!, 'reply', [
          { text: 'Round per line?', options: [] },
        ]);
        await vi.waitFor(() => expect(built.oracleRuntime.sessions).toHaveLength(1));

        // Act
        await intend.call({ taskId: 'task-1' }, { deltas: [REMOVE_CARD] });
        built.clock.set('2026-12-11T10:00:01.000Z');
        await intend.call({ taskId: 'task-1' }, { deltas: [ADD_WALLET] });
        await answerOracle(built, 'pass: 1');
        await blocking;
        await answerOracle(built, 'NONE');

        // Assert
        const asked = built.oracleRuntime.sessions.map((session) => session.prompts[0] ?? '');
        expect({
          asked: asked.length,
          latest: asked[1]?.includes('+ Checkout: Pay by wallet'),
          replaced: asked[1]?.includes('Cards are gone'),
        }).toEqual({ asked: 2, latest: true, replaced: false });
      });

      it('records no spec change from an empty list, and says one change and one scenario in the singular', async () => {
        // Arrange
        const { intend } = await setup();

        // Act
        const replies = [
          await intend.call({ taskId: 'task-1' }, { deltas: [] }),
          await intend.call(
            { taskId: 'task-5' },
            { deltas: [{ ...ADD_WALLET, scenarios: ADD_WALLET.scenarios?.slice(0, 1) }] },
          ),
        ];

        // Assert
        expect(replies).toEqual([
          {
            text: 'Recorded the intended change: 0 changes, 0 scenarios.\nNo spec change.',
            isError: false,
          },
          {
            text:
              'Recorded the intended change: 1 change, 1 scenario.\n' +
              '+ Checkout: Pay by wallet\n' +
              '  scn-1 When the wallet has funds, then the order is paid [unmarked]',
            isError: false,
          },
        ]);
      });

      it('replaces the change before, and says when the user approved the plan before it', async () => {
        // Arrange
        const { built, intend } = await setup();
        await intend.call({ taskId: 'task-1' }, { deltas: [ADD_WALLET] });
        await built.specChanges.approved(TASKS[0]!);

        // Act
        const reply = await intend.call({ taskId: 'task-1' }, { deltas: [REMOVE_CARD] });

        // Assert
        expect(reply).toEqual({
          text:
            'Recorded the intended change: 1 change, 0 scenarios.\n' +
            '- req-1 Pay by card (Cards are gone)\n' +
            'It replaces the one before.\n' +
            'The user approved the plan before this change: it shows as changed after approval.',
          isError: false,
        });
      });
    });

    describe('error handling', () => {
      it('refuses a sub-task: its lead records the change', async () => {
        // Arrange
        const { built, intend } = await setup();

        // Act
        const reply = await intend.call({ taskId: 'task-2' }, { deltas: [ADD_WALLET] });

        // Assert
        expect({ reply, change: built.specChanges.of('task-2') }).toEqual({
          reply: {
            text: "Only your task's lead records its intended change. Say in your reply what the spec should gain or lose: it goes back to them.",
            isError: true,
          },
          change: undefined,
        });
      });

      it("refuses the floor director's desk, a closed task and a task that is gone", async () => {
        // Arrange
        const { intend } = await setup();

        // Act
        const replies = [
          await intend.call({ taskId: 'task-3' }, { deltas: [ADD_WALLET] }),
          await intend.call({ taskId: 'task-4' }, { deltas: [ADD_WALLET] }),
          await intend.call({ taskId: 'gone' }, { deltas: [ADD_WALLET] }),
        ];

        // Assert
        expect(replies).toEqual([
          {
            text: "Not recorded: the floor director's desk changes no spec; the director routes the work, and never builds it.",
            isError: true,
          },
          { text: 'Not recorded: this task is closed.', isError: true },
          { text: 'This task is gone.', isError: true },
        ]);
      });

      it('refuses a change the spec cannot take, with why', async () => {
        // Arrange
        const { intend } = await setup();

        // Act
        const replies = [
          await intend.call(
            { taskId: 'task-1' },
            { deltas: [{ kind: 'remove', requirement: 'req-9', why: 'Old' }] },
          ),
          await intend.call({ taskId: 'task-1' }, { deltas: [{ ...ADD_WALLET, title: '' }] }),
        ];

        // Assert
        expect(replies).toEqual([
          {
            text: "The floor's spec has no requirement req-9: read the spec for its ids.",
            isError: true,
          },
          { text: 'Title the requirement.', isError: true },
        ]);
      });

      it(`refuses more than ${MAX_DELTAS} deltas`, async () => {
        // Arrange
        const { intend } = await setup();

        // Act
        const reply = await intend.call(
          { taskId: 'task-1' },
          { deltas: Array.from({ length: MAX_DELTAS + 1 }, () => ADD_WALLET) },
        );

        // Assert
        expect(reply).toEqual({ text: expect.stringContaining('Invalid input'), isError: true });
      });

      it('says when the office could not save the change', async () => {
        // Arrange
        const { built, intend } = await setup();
        built.specChangeRecords.failOn('save', new StorageFailure('disk'));

        // Act
        const reply = await intend.call({ taskId: 'task-1' }, { deltas: [ADD_WALLET] });

        // Assert
        expect(reply).toEqual({
          text: 'Not recorded: the office could not save it.',
          isError: true,
        });
      });
    });
  });

  describe('spec_verify', () => {
    describe('happy path', () => {
      it("marks a scenario of the root task's change from the lead and from a sub-task, the latest mark replacing one before", async () => {
        // Arrange
        const { built, intend, verify } = await setup();
        await intend.call({ taskId: 'task-1' }, { deltas: [ADD_WALLET] });

        // Act
        const replies = [
          await verify.call(
            { taskId: 'task-2' },
            { scenario: 'scn-1', outcome: 'failed', evidence: 'wallet.test.ts failed' },
          ),
          await verify.call(
            { taskId: 'task-1' },
            { scenario: 'scn-2', outcome: 'verified', evidence: 'empty wallet test' },
          ),
          await verify.call(
            { taskId: 'task-2' },
            { scenario: 'scn-1', outcome: 'verified', evidence: '  wallet.test.ts  ' },
          ),
        ];

        // Assert
        expect({ replies, marks: built.specChanges.of('task-1')?.marks }).toEqual({
          replies: [
            { text: 'Marked scn-1 failed. 0 of 2 scenarios verified.', isError: false },
            { text: 'Marked scn-2 verified. 1 of 2 scenarios verified.', isError: false },
            { text: 'Marked scn-1 verified. 2 of 2 scenarios verified.', isError: false },
          ],
          marks: [
            expect.objectContaining({ scenarioId: 'scn-2', by: 'Rita', taskId: 'task-1' }),
            expect.objectContaining({
              scenarioId: 'scn-1',
              outcome: 'verified',
              evidence: 'wallet.test.ts',
              by: 'Tomás',
              taskId: 'task-2',
            }),
          ],
        });
      });

      it('marks for a person with no desk as a colleague, and says one scenario in the singular', async () => {
        // Arrange
        const { built, intend, verify } = await setup();
        await intend.call(
          { taskId: 'task-5' },
          { deltas: [{ ...ADD_WALLET, scenarios: ADD_WALLET.scenarios?.slice(0, 1) }] },
        );

        // Act
        const reply = await verify.call(
          { taskId: 'task-5' },
          { scenario: 'scn-1', outcome: 'verified', evidence: 'wallet.test.ts' },
        );

        // Assert
        expect({ reply, by: built.specChanges.of('task-5')?.marks[0]?.by }).toEqual({
          reply: { text: 'Marked scn-1 verified. 1 of 1 scenario verified.', isError: false },
          by: 'A colleague',
        });
      });
    });

    describe('error handling', () => {
      it('refuses when the task has no intended change, and for a task that is gone', async () => {
        // Arrange
        const { verify } = await setup();

        // Act
        const replies = [
          await verify.call(
            { taskId: 'task-2' },
            { scenario: 'scn-1', outcome: 'verified', evidence: 'wallet.test.ts' },
          ),
          await verify.call(
            { taskId: 'gone' },
            { scenario: 'scn-1', outcome: 'verified', evidence: 'wallet.test.ts' },
          ),
        ];

        // Assert
        expect(replies).toEqual([
          {
            text: 'Your task has no intended change to check yet: its lead records it with spec_intend.',
            isError: true,
          },
          { text: 'This task is gone.', isError: true },
        ]);
      });

      it("refuses a scenario the change does not have, naming at most 20 of the change's scenarios", async () => {
        // Arrange
        const { intend, verify } = await setup();
        await intend.call({ taskId: 'task-1' }, { deltas: [ADD_WALLET] });
        await intend.call({ taskId: 'task-5' }, { deltas: [] });
        const many = Array.from({ length: 11 }, (_, index) => ({
          ...ADD_WALLET,
          capability: `Capability ${index}`,
        }));
        const { intend: intendMany, verify: verifyMany } = await setup();
        await intendMany.call({ taskId: 'task-1' }, { deltas: many });

        // Act
        const replies = [
          await verify.call(
            { taskId: 'task-1' },
            { scenario: 'scn-9', outcome: 'verified', evidence: 'wallet.test.ts' },
          ),
          await verify.call(
            { taskId: 'task-5' },
            { scenario: 'scn-9', outcome: 'verified', evidence: 'wallet.test.ts' },
          ),
          await verifyMany.call(
            { taskId: 'task-1' },
            { scenario: 'scn-99', outcome: 'verified', evidence: 'wallet.test.ts' },
          ),
        ];

        // Assert
        const twenty = Array.from({ length: 20 }, (_, index) => `scn-${index + 1}`).join(', ');
        expect(replies).toEqual([
          {
            text: 'The intended change has no scenario scn-9. Its scenarios: scn-1, scn-2.',
            isError: true,
          },
          {
            text: 'The intended change has no scenario scn-9: it has none.',
            isError: true,
          },
          {
            text: `The intended change has no scenario scn-99. Its scenarios: ${twenty} … and 2 more.`,
            isError: true,
          },
        ]);
      });

      it('refuses empty evidence, and evidence past its limit', async () => {
        // Arrange
        const { intend, verify } = await setup();
        await intend.call({ taskId: 'task-1' }, { deltas: [ADD_WALLET] });

        // Act
        const replies = [
          await verify.call(
            { taskId: 'task-1' },
            { scenario: 'scn-1', outcome: 'verified', evidence: '  ' },
          ),
          await verify.call(
            { taskId: 'task-1' },
            { scenario: 'scn-1', outcome: 'verified', evidence: 'e'.repeat(EVIDENCE_MAX + 1) },
          ),
        ];

        // Assert
        expect(replies).toEqual([
          {
            text: "Give the evidence: a test's name, the end of a command's output or a screenshot's path.",
            isError: true,
          },
          { text: expect.stringContaining('Invalid input'), isError: true },
        ]);
      });

      it('says when the office could not save the mark', async () => {
        // Arrange
        const { built, intend, verify } = await setup();
        await intend.call({ taskId: 'task-1' }, { deltas: [ADD_WALLET] });
        built.specChangeRecords.failOn('save', new StorageFailure('disk'));

        // Act
        const reply = await verify.call(
          { taskId: 'task-1' },
          { scenario: 'scn-1', outcome: 'verified', evidence: 'wallet.test.ts' },
        );

        // Assert
        expect(reply).toEqual({ text: 'Not marked: the office could not save it.', isError: true });
      });
    });
  });
});
