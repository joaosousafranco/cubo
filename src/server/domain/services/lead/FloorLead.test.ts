import type { LeadEntry } from '#shared/kernel/Lead';

import { aFloor, aHarness, anAgentType, aStaffMember, aTask } from '../../../test/builders';
import { answerOracle, flush, testOffice } from '../../../test/TestOffice';
import { TEST_NOW } from '../../../test/TestSystem';
import { FloorNotFoundFailure } from '../../models/floor/failures/FloorNotFoundFailure';
import { StorageFailure } from '../../models/shared/failures/StorageFailure';
import { StaffNotFoundFailure } from '../../models/staff/failures/StaffNotFoundFailure';
import { StaffNotOnFloorFailure } from '../../models/staff/failures/StaffNotOnFloorFailure';
import { MAX_LEAD_ENTRIES } from './FloorLead';

const RITA = aStaffMember();
const MARTA = aStaffMember({ id: 'staff-2', name: 'Marta', agentTypeId: 'reviewer' });
const RUI = aStaffMember({ id: 'staff-3', name: 'Rui', floorId: 'floor-2' });
const REVIEWER = anAgentType({
  id: 'reviewer',
  title: 'Reviewer',
  instructions: 'Keep changes small.',
  harnessId: 'harness-2',
});
const QUESTIONS = [
  { text: 'Round per line or per invoice?', options: ['Per line', 'Per invoice'] },
  { text: 'Update the docs?', options: [] },
];

function office(lead: string | null = 'staff-2') {
  return testOffice({
    floors: [
      aFloor(lead ? { lead: { staffId: lead, since: TEST_NOW } } : {}),
      aFloor({ id: 'floor-2', name: 'finance', path: '/work/finance' }),
    ],
    staff: [RITA, MARTA, RUI],
    agentTypes: [anAgentType(), REVIEWER],
    harnesses: [aHarness(), aHarness({ id: 'harness-2', name: 'Other' })],
  });
}

const entry = (index: number, overrides: Partial<LeadEntry> = {}): LeadEntry => ({
  id: `old-${index}`,
  floorId: 'floor-1',
  at: new Date(Date.parse(TEST_NOW) - (index + 1) * 1000).toISOString(),
  kind: 'gave',
  leadId: 'staff-2',
  leadName: 'Marta',
  ...overrides,
});

describe('FloorLead', () => {
  describe('the seat', () => {
    it('seats a person of the floor, changes who sits there, and leaves the desk empty, keeping each in the log', async () => {
      // Arrange
      const built = office(null);

      // Act
      const seated = await built.lead.seat('floor-1', 'staff-2');
      const again = await built.lead.seat('floor-1', 'staff-2');
      const changed = await built.lead.seat('floor-1', 'staff-1');
      const [floor] = await built.floors.get('floor-1');
      const emptied = await built.lead.seat('floor-1', null);
      const stillEmpty = await built.lead.seat('floor-1', null);
      const [after] = await built.floors.get('floor-1');
      await flush();

      // Assert
      expect({
        results: [seated, again, changed, emptied, stillEmpty].map(([, failure]) => failure),
        lead: floor?.lead,
        after: after?.lead,
        log: built.lead.list().map(({ kind, leadName }) => `${kind} ${leadName}`),
        stored: built.leadRecords.all().length,
      }).toEqual({
        results: [undefined, undefined, undefined, undefined, undefined],
        lead: { staffId: 'staff-1', since: TEST_NOW },
        after: undefined,
        log: ['left Rita', 'seated Rita', 'left Marta', 'seated Marta'],
        stored: 4,
      });
    });

    it('empties a desk whose lead is gone without a log entry', async () => {
      // Arrange
      const built = office('staff-9');

      // Act
      const [, failure] = await built.lead.seat('floor-1', null);

      // Assert
      expect({ failure, lead: (await built.floors.get('floor-1'))[0]?.lead, log: built.lead.list() }).toEqual({
        failure: undefined,
        lead: undefined,
        log: [],
      });
    });

    it('seats only a person who works on the floor', async () => {
      // Arrange
      const built = office();

      // Act
      const results = [
        await built.lead.seat('floor-9', 'staff-1'),
        await built.lead.seat('floor-1', 'staff-9'),
        await built.lead.seat('floor-1', 'staff-3'),
      ];

      // Assert
      expect(results.map(([, failure]) => failure)).toEqual([
        new FloorNotFoundFailure('floor-9'),
        new StaffNotFoundFailure('staff-9'),
        new StaffNotOnFloorFailure('staff-3', 'floor-1'),
      ]);
    });

    it('says when the office cannot read or keep the seat', async () => {
      // Arrange
      const failure = new StorageFailure('disk');
      const unreadable = office();
      unreadable.floors.failOn('get', failure);
      const noStaff = office();
      noStaff.staff.failOn('get', failure);
      const unsaved = office();
      unsaved.floors.failOn('save', failure);

      // Act
      const results = [
        await unreadable.lead.seat('floor-1', 'staff-1'),
        await noStaff.lead.seat('floor-1', 'staff-1'),
        await unsaved.lead.seat('floor-1', 'staff-1'),
        await unsaved.lead.seat('floor-1', null),
      ];

      // Assert
      expect(results.map(([, each]) => each)).toEqual([failure, failure, failure, failure]);
    });
  });

  describe('the log', () => {
    it('loads the newest entries first, at most as many as it keeps, and says when it cannot', async () => {
      // Arrange
      const built = office();
      for (let index = 0; index <= MAX_LEAD_ENTRIES; index += 1) await built.leadRecords.save(entry(index));
      const broken = office();
      broken.leadRecords.failOn('list', new StorageFailure('disk'));

      // Act
      const [, failure] = await built.lead.load();
      const [, brokenFailure] = await broken.lead.load();

      // Assert
      expect({
        failure,
        brokenFailure,
        count: built.lead.list().length,
        first: built.lead.list()[0]?.id,
        last: built.lead.list().at(-1)?.id,
      }).toEqual({
        failure: undefined,
        brokenFailure: new StorageFailure('disk'),
        count: MAX_LEAD_ENTRIES,
        first: 'old-0',
        last: `old-${MAX_LEAD_ENTRIES - 1}`,
      });
    });

    it('forgets the oldest entry when it is full', async () => {
      // Arrange
      const built = office();
      for (let index = 0; index < MAX_LEAD_ENTRIES; index += 1) await built.leadRecords.save(entry(index));
      await built.lead.load();

      // Act
      await built.lead.gave(aTask());
      await flush();

      // Assert
      expect({
        count: built.lead.list().length,
        stored: (await built.leadRecords.list())[0]?.length,
        oldest: (await built.leadRecords.get(`old-${MAX_LEAD_ENTRIES - 1}`))[0],
      }).toEqual({ count: MAX_LEAD_ENTRIES, stored: MAX_LEAD_ENTRIES, oldest: undefined });
    });
  });

  describe('handing out work', () => {
    it('opens the triage question as the lead, and as before on a floor without one', async () => {
      // Arrange
      const built = office();

      // Act
      const withLead = await built.lead.triagePreface('floor-1');
      const without = await built.lead.triagePreface('floor-2');
      const gone = await built.lead.triagePreface('floor-9');

      // Assert
      expect({ withLead, without, gone }).toEqual({
        withLead: 'You are Marta, the lead of the floor "orders-api", and you hand out its work. ',
        without: '',
        gone: '',
      });
    });

    it('keeps who the lead gave a task to, and nothing on a floor without a lead', async () => {
      // Arrange
      const built = office();

      // Act
      await built.lead.gave(aTask(), 'Rita');
      await built.lead.gave(aTask({ id: 'task-2', title: 'Write the brief', staffId: undefined }));
      await built.lead.gave(aTask({ id: 'task-3', floorId: 'floor-2' }), 'Rui');

      // Assert
      expect(built.lead.list().map(({ id: _id, at: _at, ...rest }) => rest)).toEqual([
        {
          floorId: 'floor-1',
          kind: 'gave',
          leadId: 'staff-2',
          leadName: 'Marta',
          taskId: 'task-2',
          taskTitle: 'Write the brief',
        },
        {
          floorId: 'floor-1',
          kind: 'gave',
          leadId: 'staff-2',
          leadName: 'Marta',
          taskId: 'task-1',
          taskTitle: 'Fix the bug',
          staffId: 'staff-1',
          text: 'Rita',
        },
      ]);
    });
  });

  describe('answering questions', () => {
    it('answers every question on its own type’s harness, and proposes a rule for the user’s OK', async () => {
      // Arrange
      const built = office();
      await built.rules.add({ kind: 'instruction', title: 'Tests', text: 'Write tests first.', floorId: 'floor-1' });

      // Act
      const deciding = built.lead.answer(aTask(), 'Done.\n\nPer line or per invoice? Docs?', QUESTIONS);
      await answerOracle(built, 'answer: 1 | Per line\nanswer: 2 | Yes\nrule: Round VAT per line.');
      const decision = await deciding;

      // Assert
      const prompt = built.oracleRuntime.sessions[0]?.prompts[0] ?? '';
      expect({
        decision,
        harness: built.oracleRuntime.requests[0]?.harness.id,
        brief: prompt.includes('Your own way of working:\nKeep changes small.'),
        rules: prompt.includes('- Write tests first.'),
        person: prompt.includes('Rita, a Software Engineer on your floor'),
        proposed: built.rules
          .list()
          .filter((rule) => rule.suggested)
          .map(({ title, proposedBy, floorId }) => ({ title, proposedBy, floorId })),
        log: built.lead.list().map(({ kind, text }) => [kind, text]),
      }).toEqual({
        decision: {
          kind: 'answered',
          message:
            '[Marta, the floor lead, answers your questions]\n1. Round per line or per invoice?\n   → Per line\n2. Update the docs?\n   → Yes',
        },
        harness: 'harness-2',
        brief: true,
        rules: true,
        person: true,
        proposed: [
          { title: 'Round VAT per line.', proposedBy: { name: 'Marta', taskId: 'task-1' }, floorId: 'floor-1' },
        ],
        log: [
          ['answered', expect.stringContaining('→ Per line')],
          ['proposed', 'Round VAT per line.'],
        ],
      });
    });

    it('passes the questions it cannot settle to the user, with its suggestion first', async () => {
      // Arrange
      const built = office();

      // Act
      const deciding = built.lead.answer(aTask(), 'Per line or per invoice? Docs?', QUESTIONS);
      await answerOracle(built, `answer: 1 | Per invoice\npass: 2\nrule: ${'x'.repeat(4001)}`);
      const decision = await deciding;

      // Assert
      expect({ decision, log: built.lead.list().map(({ kind, text }) => [kind, text]) }).toEqual({
        decision: {
          kind: 'user',
          questions: [
            { text: 'Round per line or per invoice?', options: ['Per invoice', 'Per line'] },
            { text: 'Update the docs?', options: [] },
          ],
        },
        log: [['passed', '1/2']],
      });
    });

    it('leaves the questions to the user without a lead, for the lead’s own task, and for a task without a person', async () => {
      // Arrange
      const built = office();

      // Act
      const decisions = [
        await built.lead.answer(aTask({ floorId: 'floor-2', staffId: 'staff-3' }), 'reply', QUESTIONS),
        await built.lead.answer(aTask({ staffId: 'staff-2' }), 'reply', QUESTIONS),
        await built.lead.answer(aTask({ staffId: undefined }), 'reply', QUESTIONS),
      ];

      // Assert
      expect({ decisions, asked: built.oracleRuntime.sessions.length }).toEqual({
        decisions: [0, 1, 2].map(() => ({ kind: 'user', questions: QUESTIONS })),
        asked: 0,
      });
    });

    it('leaves the questions to the user when its model cannot answer', async () => {
      // Arrange
      const built = office();
      await built.agentTypes.save({ ...REVIEWER, harnessId: 'gone' });

      // Act
      const decision = await built.lead.answer(aTask(), 'reply', QUESTIONS);

      // Assert
      expect({ decision, log: built.lead.list() }).toEqual({
        decision: { kind: 'user', questions: QUESTIONS },
        log: [],
      });
    });

    it('asks on the office’s harness when the lead’s type is gone, and names an unknown person by their type', async () => {
      // Arrange
      const built = office();
      await built.staff.save({ ...MARTA, agentTypeId: 'gone' });

      // Act
      const deciding = built.lead.answer(aTask({ staffId: 'staff-9', agentTypeId: 'tester' }), 'reply', QUESTIONS);
      await answerOracle(built, 'pass: 1\npass: 2');
      const decision = await deciding;

      // Assert
      expect({
        decision,
        harness: built.oracleRuntime.requests[0]?.harness.id,
        person: built.oracleRuntime.sessions[0]?.prompts[0]?.includes('tester, a tester on your floor'),
      }).toEqual({ decision: { kind: 'user', questions: QUESTIONS }, harness: 'harness-1', person: true });
    });

    it('lets the user answer after the lead answered a task three times in a row, and counts again after that', async () => {
      // Arrange
      const built = office();
      const at = (index: number) => new Date(Date.parse(TEST_NOW) + index * 1000).toISOString();
      for (const [index, kind, taskId] of [
        [0, 'passed', 'task-1'],
        [1, 'answered', 'task-1'],
        [2, 'answered', 'task-1'],
        [3, 'answered', 'task-2'],
        [4, 'proposed', 'task-1'],
        [5, 'answered', 'task-1'],
      ] as const) {
        await built.leadRecords.save(entry(index, { id: `e-${index}`, at: at(index), kind, taskId }));
      }
      await built.lead.load();

      // Act
      const decision = await built.lead.answer(aTask(), 'reply', QUESTIONS);
      const next = built.lead.answer(aTask(), 'reply', QUESTIONS);
      await answerOracle(built, 'answer: 1 | Per line\nanswer: 2 | No');
      const counted = await next;

      // Assert
      expect({ decision, first: built.lead.list()[1]?.kind, counted: counted.kind }).toEqual({
        decision: { kind: 'user', questions: QUESTIONS },
        first: 'passed',
        counted: 'answered',
      });
    });
  });
});
