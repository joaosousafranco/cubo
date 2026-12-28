import type { LeadEntry } from '@cubo/contract/kernel/Lead';
import { Fail } from '@jsfsi-core/ts-crossplatform';

import { aFloor, aHarness, anAgentType, aStaffMember, aTask } from '../../../../test/builders';
import { TestModels } from '../../../../test/TestModels';
import { answerOracle, flush, testOffice } from '../../../../test/TestOffice';
import { TEST_NOW } from '../../../../test/TestSystem';
import { AgentTypeNotFoundFailure } from '../../models/AgentTypeNotFoundFailure';
import { DIRECTOR_DEPARTMENT } from '../../models/Floor';
import { FloorHasLeadFailure } from '../../models/FloorHasLeadFailure';
import { FloorNotFoundFailure } from '../../models/FloorNotFoundFailure';
import type { SpecCapability } from '../../models/SpecCapability';
import type { SpecChange } from '../../models/SpecChange';
import { StorageFailure } from '../../models/StorageFailure';
import { MAX_LEAD_ENTRIES } from './FloorLead';

const RITA = aStaffMember();
const MARTA = aStaffMember({ id: 'staff-2', name: 'Marta', agentTypeId: 'reviewer' });
const ZOE = aStaffMember({
  id: 'staff-4',
  name: 'Zoe',
  agentTypeId: 'reviewer',
  floorId: 'floor-2',
});
const RUI = aStaffMember({ id: 'staff-3', name: 'Rui', floorId: 'floor-2' });
const REVIEWER = anAgentType({
  id: 'reviewer',
  title: 'Reviewer',
  instructions: 'Keep changes small.',
  harnessId: 'harness-2',
});
const DIRECTOR_TYPE = anAgentType({ id: 'floor-director', title: 'Floor Director', hidden: true });
const WORKTREE = { repository: '/work/orders-api', path: '/work/trees/fix', branch: 'fix' };
const QUESTIONS = [
  { text: 'Round per line or per invoice?', options: ['Per line', 'Per invoice'] },
  { text: 'Update the docs?', options: [] },
];

function officeOptions(lead: string | null = 'staff-2') {
  return {
    folders: ['/work/orders-api', '/work/finance', '/work/trees/fix', '/work/trees/parent'],
    floors: [
      aFloor(lead ? { lead: { staffId: lead, since: TEST_NOW } } : {}),
      aFloor({ id: 'floor-2', name: 'finance', path: '/work/finance' }),
    ],
    staff: [RITA, MARTA, RUI],
    agentTypes: [anAgentType(), REVIEWER, DIRECTOR_TYPE],
    harnesses: [aHarness(), aHarness({ id: 'harness-2', name: 'Other' })],
  };
}

const OFFICE_OPTIONS = officeOptions();

const models = new TestModels();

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
      scenarios: [{ id: 'scn-1', when: 'the card is valid', then: 'the order is paid' }],
    },
    {
      id: 'req-2',
      title: 'Receipts',
      statement: 'A paid order sends a receipt.',
      scenarios: [{ id: 'scn-7', when: 'an order is paid', then: 'a receipt is sent' }],
    },
  ],
  kept: true,
  source: { kind: 'you' },
  createdAt: TEST_NOW,
  updatedAt: TEST_NOW,
};
const SHIPPING: SpecCapability = {
  ...CHECKOUT,
  id: 'cap-2',
  name: 'Shipping',
  description: 'Sending orders.',
  requirements: [],
};
const REFUNDS: SpecCapability = {
  ...CHECKOUT,
  id: 'cap-3',
  name: 'Refunds',
  description: 'Giving money back.',
  requirements: [
    {
      id: 'req-5',
      title: 'Refund',
      statement: 'A buyer gets a refund.',
      scenarios: [{ id: 'scn-5', when: 'a refund is asked', then: 'it is paid' }],
    },
  ],
};

/** A change to req-1, and an add to a kept capability or a new one. */
function aChange(overrides: Partial<SpecChange> = {}): SpecChange {
  return {
    id: 'task-1',
    floorId: 'floor-1',
    deltas: [
      {
        id: 'dlt-1',
        kind: 'change',
        capabilityId: 'cap-1',
        requirementId: 'req-1',
        title: 'Pay by card or debit card',
        statement: 'A buyer pays with a card.',
        scenarios: [{ id: 'scn-1', when: 'the card is valid', then: 'the order is paid' }],
        base: CHECKOUT.requirements[0]!,
      },
      {
        id: 'dlt-2',
        kind: 'add',
        capability: 'Shipping',
        capabilityId: 'cap-2',
        title: 'Ship abroad',
        statement: 'Orders ship abroad.',
        scenarios: [{ id: 'scn-9', when: 'an order is abroad', then: 'it ships' }],
      },
    ],
    marks: [],
    createdAt: TEST_NOW,
    updatedAt: TEST_NOW,
    ...overrides,
  };
}

const ONLY_NEW: SpecChange['deltas'] = [
  {
    id: 'dlt-3',
    kind: 'add',
    capability: 'Wishlists',
    title: 'Keep a wishlist',
    statement: 'A buyer keeps a wishlist.',
    scenarios: [{ id: 'scn-10', when: 'a buyer saves an item', then: 'it is on the wishlist' }],
  },
];

function office(lead: string | null = 'staff-2') {
  return testOffice(officeOptions(lead));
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
    it('hires a floor director into the director’s office and seats them, keeping it in the log', async () => {
      // Arrange
      const built = office(null);

      // Act
      const [hired, failure] = await built.lead.hire('floor-1');
      const [floor] = await built.floors.get('floor-1');
      await flush();

      // Assert
      expect({
        failure,
        type: hired?.agentTypeId,
        lead: floor?.lead,
        department: floor?.departments.find((d) => d.id === hired?.departmentId)?.name,
        log: built.lead.list().map(({ kind, leadId }) => `${kind} ${leadId}`),
      }).toEqual({
        failure: undefined,
        type: 'floor-director',
        lead: { staffId: hired?.id, since: TEST_NOW },
        department: DIRECTOR_DEPARTMENT,
        log: [`seated ${hired?.id}`],
      });
    });

    it('hires one director when two hires for the floor come at once', async () => {
      // Arrange
      const built = office(null);

      // Act
      const results = await Promise.all([built.lead.hire('floor-1'), built.lead.hire('floor-1')]);

      // Assert
      const directors = built.staff
        .all()
        .filter((member) => member.agentTypeId === 'floor-director');
      expect({
        failures: results.map(([, failure]) => failure),
        directors: directors.map((member) => member.id),
        lead: built.floors.find('floor-1')?.lead?.staffId,
        offices: built.floors
          .find('floor-1')
          ?.departments.filter((d) => d.name === DIRECTOR_DEPARTMENT).length,
      }).toEqual({
        failures: [undefined, new FloorHasLeadFailure('floor-1')],
        directors: [results[0]?.[0]?.id],
        lead: results[0]?.[0]?.id,
        offices: 1,
      });
    });

    it('hires no second director, and leaves the floor as it was when nobody could be hired', async () => {
      // Arrange
      const taken = office('staff-2');
      const noType = office(null);
      await noType.agentTypes.remove('floor-director');

      // Act
      const [, takenFailure] = await taken.lead.hire('floor-1');
      const [, noTypeFailure] = await noType.lead.hire('floor-1');
      const [, missing] = await noType.lead.hire('floor-9');

      // Assert
      expect({
        takenFailure,
        noTypeFailure,
        missing,
        departments: noType.floors.find('floor-1')?.departments.map((d) => d.name),
      }).toEqual({
        takenFailure: new FloorHasLeadFailure('floor-1'),
        noTypeFailure: new AgentTypeNotFoundFailure('floor-director'),
        missing: new FloorNotFoundFailure('floor-9'),
        departments: ['Engineering'],
      });
    });

    it('still hires after a hire for the floor that threw', async () => {
      // Arrange
      const built = office(null);
      vi.spyOn(built.floors, 'get').mockRejectedValueOnce(new Error('disk'));

      // Act
      const [thrown, hired] = await Promise.allSettled([
        built.lead.hire('floor-1'),
        built.lead.hire('floor-1'),
      ]);

      // Assert
      expect({
        thrown: thrown.status,
        hired: hired.status === 'fulfilled' ? hired.value[0]?.agentTypeId : undefined,
      }).toEqual({ thrown: 'rejected', hired: 'floor-director' });
    });

    it('says when it cannot read the floor, keep the office or seat the hire', async () => {
      // Arrange
      const failure = new StorageFailure('disk');
      const unreadable = office(null);
      unreadable.floors.failOn('get', failure);
      const unsaved = office(null);
      unsaved.floors.failOn('save', failure);
      const unseated = office(null);
      const save = unseated.floors.save.bind(unseated.floors);
      vi.spyOn(unseated.floors, 'save')
        .mockImplementationOnce(save)
        .mockResolvedValueOnce(Fail(failure));

      // Act
      const results = [
        await unreadable.lead.hire('floor-1'),
        await unsaved.lead.hire('floor-1'),
        await unseated.lead.hire('floor-1'),
      ];

      // Assert
      expect(results.map(([, each]) => each)).toEqual([failure, failure, failure]);
    });

    it('frees the desk when the director is fired: the log keeps that they left, and their office waits for the next one', async () => {
      // Arrange
      const built = office(null);
      const [hired] = await built.lead.hire('floor-1');

      // Act
      const [, failure] = await built.staffService.fire(hired!.id);
      const [floor] = await built.floors.get('floor-1');
      await flush();
      const log = built.lead.list().map(({ kind, leadId }) => `${kind} ${leadId}`);
      const [next] = await built.lead.hire('floor-1');
      const [after] = await built.floors.get('floor-1');

      // Assert
      expect({
        failure,
        lead: floor?.lead,
        departments: floor?.departments.map((d) => d.name),
        log,
        rejoined: next?.departmentId === hired?.departmentId,
        departmentsAfter: after?.departments.length,
      }).toEqual({
        failure: undefined,
        lead: undefined,
        departments: ['Engineering', DIRECTOR_DEPARTMENT],
        log: [`left ${hired!.id}`, `seated ${hired!.id}`],
        rejoined: true,
        departmentsAfter: 2,
      });
    });

    it('leaves the desk as it is when someone else leaves, and says when it cannot free it', async () => {
      // Arrange
      const failure = new StorageFailure('disk');
      const built = office('staff-2');
      const unreadable = office('staff-2');
      unreadable.floors.failOn('get', failure);
      const unsaved = office('staff-2');
      unsaved.floors.failOn('save', failure);

      // Act
      const results = [
        await built.lead.leave(RITA),
        await built.lead.leave(RUI),
        await unreadable.lead.leave(MARTA),
        await unsaved.lead.leave(MARTA),
      ];

      // Assert
      expect({
        failures: results.map(([, each]) => each),
        lead: built.floors.find('floor-1')?.lead,
        log: built.lead.list(),
      }).toEqual({
        failures: [undefined, undefined, failure, failure],
        lead: { staffId: 'staff-2', since: TEST_NOW },
        log: [],
      });
    });
  });

  describe('the log', () => {
    it('loads the newest entries first, at most as many as it keeps, and says when it cannot', async () => {
      // Arrange
      const built = office();
      for (let index = 0; index <= MAX_LEAD_ENTRIES; index += 1)
        await built.leadRecords.save(entry(index));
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
      for (let index = 0; index < MAX_LEAD_ENTRIES; index += 1)
        await built.leadRecords.save(entry(index));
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

  describe('conflict entries', () => {
    it('keeps a conflict entry when later entries push the log past its size, and forgets one on request', async () => {
      // Arrange
      const built = office();
      await built.leadRecords.save(entry(0, { id: 'conflict-1', kind: 'conflict', text: 'a|b' }));
      for (let index = 1; index <= MAX_LEAD_ENTRIES; index += 1)
        await built.leadRecords.save(entry(index));
      await built.lead.load();
      const loaded = built.lead.list().map((each) => each.id);
      const director = RITA;

      // Act
      for (let index = 0; index < MAX_LEAD_ENTRIES; index += 1)
        built.lead.note('floor-1', director, { kind: 'left' });
      await flush();
      const kept = built.lead.list().filter((each) => each.kind === 'conflict');
      const events = vi.spyOn(built.events, 'publish');
      built.lead.forget('conflict-1');
      built.lead.forget('missing');
      await flush();

      // Assert
      expect({
        loaded: loaded.includes('conflict-1'),
        kept: kept.map((each) => each.id),
        count: built.lead.list().length,
        forgotten: built.lead.list().some((each) => each.id === 'conflict-1'),
        stored: (await built.leadRecords.get('conflict-1'))[0],
        published: events.mock.calls.filter(([event]) => event.type === 'office.changed').length,
      }).toEqual({
        loaded: true,
        kept: ['conflict-1'],
        count: MAX_LEAD_ENTRIES,
        forgotten: false,
        stored: undefined,
        published: 1,
      });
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
      await built.rules.add({
        kind: 'instruction',
        title: 'Tests',
        text: 'Write tests first.',
        floorId: 'floor-1',
      });

      // Act
      const deciding = built.lead.answer(
        aTask(),
        'Done.\n\nPer line or per invoice? Docs?',
        QUESTIONS,
      );
      await answerOracle(built, 'answer: 1 | Per line\nanswer: 2 | Yes\nrule: Round VAT per line.');
      const decision = await deciding;

      // Assert
      const prompt = built.oracleRuntime.sessions[0]?.prompts[0] ?? '';
      expect({
        decision,
        harness: built.oracleRuntime.requests[0]?.harness.id,
        folder: built.oracleRuntime.requests[0]?.cwd,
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
        folder: '/work/orders-api',
        brief: true,
        rules: true,
        person: true,
        proposed: [
          {
            title: 'Round VAT per line.',
            proposedBy: { name: 'Marta', taskId: 'task-1' },
            floorId: 'floor-1',
          },
        ],
        log: [
          ['answered', expect.stringContaining('→ Per line')],
          ['proposed', 'Round VAT per line.'],
        ],
      });
    });

    it.each([
      ['a task with a worktree', [aTask({ worktree: WORKTREE })], 'task-1', '/work/trees/fix'],
      [
        'a sub-task, in its parent’s folder',
        [
          aTask({ id: 'parent', worktree: { ...WORKTREE, path: '/work/trees/parent' } }),
          aTask({ parentTaskId: 'parent' }),
        ],
        'task-1',
        '/work/trees/parent',
      ],
      ['a task without its own folder, in the floor’s', [aTask()], 'task-1', '/work/orders-api'],
    ])('asks about %s in the right folder', async (_name, tasks, id, folder) => {
      // Arrange
      const built = testOffice({
        tasks,
        folders: ['/work/orders-api', '/work/trees/fix', '/work/trees/parent'],
        floors: [aFloor({ lead: { staffId: 'staff-2', since: TEST_NOW } })],
        staff: [RITA, MARTA],
        agentTypes: [anAgentType(), REVIEWER],
        harnesses: [aHarness(), aHarness({ id: 'harness-2', name: 'Other' })],
      });
      await built.journal.load();

      // Act
      const deciding = built.lead.answer(built.journal.get(id)!, 'reply', QUESTIONS);
      await answerOracle(built, 'answer: 1 | Per line\nanswer: 2 | Yes');
      await deciding;

      // Assert
      expect(built.oracleRuntime.requests[0]?.cwd).toBe(folder);
    });

    it('briefs the lead with the asking task’s card and its parent’s, and the floor’s other cards', async () => {
      // Arrange
      const built = testOffice({
        tasks: [
          aTask({
            id: 'parent',
            title: 'Ship invoices',
            prompt: 'Ship the invoices feature',
            status: 'working',
          }),
          aTask({ parentTaskId: 'parent', title: 'Fix the VAT rounding', status: 'working' }),
          aTask({
            id: 'other',
            title: 'Add the export',
            prompt: 'CSV of invoices',
            status: 'working',
          }),
          aTask({ id: 'abroad', floorId: 'floor-2', title: 'Pay the taxes', status: 'working' }),
        ],
        folders: ['/work/orders-api', '/work/finance'],
        floors: [
          aFloor({ lead: { staffId: 'staff-2', since: TEST_NOW } }),
          aFloor({ id: 'floor-2', name: 'finance', path: '/work/finance' }),
        ],
        staff: [RITA, MARTA],
        agentTypes: [anAgentType(), REVIEWER],
        harnesses: [aHarness(), aHarness({ id: 'harness-2', name: 'Other' })],
      });
      await built.journal.load();

      // Act
      const deciding = built.lead.answer(built.journal.get('task-1')!, 'reply', QUESTIONS);
      await answerOracle(built, 'answer: 1 | Per line\nanswer: 2 | Yes');
      await deciding;

      // Assert
      const prompt = built.oracleRuntime.sessions[0]?.prompts[0] ?? '';
      const [asking = '', floor = ''] = prompt
        .split('What the floor is doing:')[1]!
        .split('The floor’s other tasks:');
      expect({
        askingOwn: asking.includes('Fix the VAT rounding'),
        askingParent: asking.includes('Ship invoices'),
        floorOther: floor.includes('Add the export'),
        floorNotAsking: floor.includes('Fix the VAT rounding') || floor.includes('Ship invoices'),
        floorNotAbroad: floor.includes('Pay the taxes'),
      }).toEqual({
        askingOwn: true,
        askingParent: true,
        floorOther: true,
        floorNotAsking: false,
        floorNotAbroad: false,
      });
    });

    it('briefs the lead with the task’s title and prompt when the board has no card for it', async () => {
      // Arrange
      const built = office();

      // Act
      const deciding = built.lead.answer(aTask({ title: 'Lost one' }), 'reply', QUESTIONS);
      await answerOracle(built, 'answer: 1 | Per line\nanswer: 2 | Yes');
      await deciding;

      // Assert
      const prompt = built.oracleRuntime.sessions[0]?.prompts[0] ?? '';
      expect(prompt.includes('The task asking:\nLost one')).toBe(true);
    });

    describe('happy path', () => {
      it("briefs the lead with the index of the floor's kept spec, never a proposal or another floor's", async () => {
        // Arrange
        const capability: SpecCapability = {
          id: 'cap-1',
          floorId: 'floor-1',
          name: 'Invoicing',
          description: 'Billing customers.',
          requirements: [],
          kept: true,
          source: { kind: 'you' },
          createdAt: TEST_NOW,
          updatedAt: TEST_NOW,
        };
        const built = testOffice({
          ...OFFICE_OPTIONS,
          spec: [
            capability,
            { ...capability, id: 'cap-2', name: 'Refunds', kept: false },
            { ...capability, id: 'cap-3', name: 'Taxes', floorId: 'floor-2' },
          ],
        });
        await built.spec.load();

        // Act
        const deciding = built.lead.answer(aTask(), 'reply', QUESTIONS);
        await answerOracle(built, 'answer: 1 | Per line\nanswer: 2 | Yes');
        await deciding;

        // Assert
        const prompt = built.oracleRuntime.sessions[0]?.prompts[0] ?? '';
        expect(prompt).toContain(
          "What the floor's product does:\n" +
            "[Floor spec: what this floor's product does — read a capability with spec_read]\n" +
            '- Invoicing: Billing customers. (0 requirements)\n' +
            'What the floor is doing:',
        );
      });

      it('briefs the lead with the intended change of the asking task’s tree', async () => {
        // Arrange
        const built = testOffice({
          ...OFFICE_OPTIONS,
          tasks: [aTask({ id: 'parent', status: 'working' }), aTask({ parentTaskId: 'parent' })],
          spec: [CHECKOUT, SHIPPING],
          specChanges: [aChange({ id: 'parent' })],
        });
        await built.journal.load();
        await built.spec.load();
        await built.specChanges.load();

        // Act
        const deciding = built.lead.answer(built.journal.get('task-1')!, 'reply', QUESTIONS);
        await answerOracle(built, 'answer: 1 | Per line\nanswer: 2 | Yes');
        await deciding;

        // Assert
        const prompt = built.oracleRuntime.sessions[0]?.prompts[0] ?? '';
        expect(prompt).toContain(
          `What this task intends to change in the spec:\n${models.specChangeText.describe(aChange())}\nWhat the floor is doing:`,
        );
      });
    });

    it('asks one floor’s questions one at a time, and another floor’s at once', async () => {
      // Arrange
      const built = testOffice({
        tasks: [
          aTask({ id: 'a' }),
          aTask({ id: 'b' }),
          aTask({ id: 'c', floorId: 'floor-2', staffId: 'staff-3' }),
        ],
        folders: ['/work/orders-api', '/work/finance'],
        floors: [
          aFloor({ lead: { staffId: 'staff-2', since: TEST_NOW } }),
          aFloor({
            id: 'floor-2',
            name: 'finance',
            path: '/work/finance',
            lead: { staffId: 'staff-4', since: TEST_NOW },
          }),
        ],
        staff: [RITA, MARTA, RUI, ZOE],
        agentTypes: [anAgentType(), REVIEWER],
        harnesses: [aHarness(), aHarness({ id: 'harness-2', name: 'Other' })],
      });
      await built.journal.load();

      // Act
      const first = built.lead.answer(built.journal.get('a')!, 'reply', QUESTIONS);
      const second = built.lead.answer(built.journal.get('b')!, 'reply', QUESTIONS);
      const other = built.lead.answer(built.journal.get('c')!, 'reply', QUESTIONS);
      await vi.waitFor(() => expect(built.oracleRuntime.sessions.length).toBeGreaterThan(1));
      await flush();
      const whileFirstRuns = built.oracleRuntime.sessions.length;
      for (const session of [...built.oracleRuntime.sessions]) {
        session.emit({ type: 'message', role: 'agent', text: 'answer: 1 | A\nanswer: 2 | B' });
        session.finishTurn();
      }
      await vi.waitFor(() => expect(built.oracleRuntime.sessions.length).toBe(3));
      const last = built.oracleRuntime.lastSession;
      last.emit({ type: 'message', role: 'agent', text: 'answer: 1 | A\nanswer: 2 | B' });
      last.finishTurn();

      // Assert
      expect({
        whileFirstRuns,
        kinds: [(await first).kind, (await second).kind, (await other).kind],
        sessions: built.oracleRuntime.sessions.length,
      }).toEqual({ whileFirstRuns: 2, kinds: ['answered', 'answered', 'answered'], sessions: 3 });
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
        await built.lead.answer(
          aTask({ floorId: 'floor-2', staffId: 'staff-3' }),
          'reply',
          QUESTIONS,
        ),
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
      const deciding = built.lead.answer(
        aTask({ staffId: 'staff-9', agentTypeId: 'tester' }),
        'reply',
        QUESTIONS,
      );
      await answerOracle(built, 'pass: 1\npass: 2');
      const decision = await deciding;

      // Assert
      expect({
        decision,
        harness: built.oracleRuntime.requests[0]?.harness.id,
        person: built.oracleRuntime.sessions[0]?.prompts[0]?.includes(
          'tester, a tester on your floor',
        ),
      }).toEqual({
        decision: { kind: 'user', questions: QUESTIONS },
        harness: 'harness-1',
        person: true,
      });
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
        await built.leadRecords.save(
          entry(index, { id: `e-${index}`, at: at(index), kind, taskId }),
        );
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

  describe('questions asked mid-turn', () => {
    const QUESTION = {
      id: 'q-1',
      title: 'Which rounding?',
      detail: 'Totals differ by a cent.',
      question: true as const,
      requestedAt: TEST_NOW,
      options: [
        { id: 'choice:0', name: 'Per line', kind: 'allow_once' as const, recommended: true },
        { id: 'choice:1', name: 'Per invoice', kind: 'allow_once' as const },
        { id: 'decline', name: 'Decline', kind: 'reject_once' as const },
      ],
    };

    describe('happy path', () => {
      it('picks the option it names, keeps it in the log, tells the user and proposes its rule', async () => {
        // Arrange
        const built = office();

        // Act
        const deciding = built.lead.answerMidTurn(aTask(), QUESTION);
        await answerOracle(built, 'answer: 1 |  per INVOICE \nrule: Round per invoice.');
        const decision = await deciding;

        // Assert
        const prompt = built.oracleRuntime.sessions[0]?.prompts[0] ?? '';
        expect({
          decision,
          asks: prompt.includes(
            'In the middle of their turn they ask you to pick one option:\n1. Which rounding?\nOptions: Per line / Per invoice\nWhat they give with the question:\n<<<\nTotals differ by a cent.',
          ),
          exactly: prompt.includes('give one option’s name exactly as written'),
          log: built.lead
            .list()
            .map(({ kind, text, taskId, staffId }) => [kind, text, taskId, staffId]),
          notice: built.events.events.find((event) => event.type === 'notice'),
        }).toEqual({
          decision: { kind: 'answered', optionId: 'choice:1', by: 'Marta' },
          asks: true,
          exactly: true,
          log: [
            [
              'answered',
              '[Marta, the floor lead, answers your questions]\n1. Which rounding?\n   → Per invoice',
              'task-1',
              'staff-1',
            ],
            ['proposed', 'Round per invoice.', 'task-1', 'staff-1'],
          ],
          notice: {
            type: 'notice',
            notice: {
              kind: 'leadAnswered',
              taskId: 'task-1',
              title: 'Fix the bug',
              staffId: 'staff-1',
              leadName: 'Marta',
              count: 1,
            },
          },
        });
      });

      it('passes to the user, recommending the one option it leaned to', async () => {
        // Arrange
        const built = office();

        // Act
        const deciding = built.lead.answerMidTurn(aTask(), QUESTION);
        await answerOracle(built, 'answer: 1 | Per invoice, but ask the user');
        const decision = await deciding;

        // Assert
        expect({ decision, log: built.lead.list().map(({ kind, text }) => [kind, text]) }).toEqual({
          decision: { kind: 'user', recommendedOptionId: 'choice:1' },
          log: [['passed', '0/1']],
        });
      });

      it('answers a sub-task’s question too, one asked without a detail', async () => {
        // Arrange
        const built = office();
        const { detail: _detail, ...bare } = QUESTION;

        // Act
        const deciding = built.lead.answerMidTurn(
          aTask({ id: 'sub', parentTaskId: 'task-1' }),
          bare,
        );
        await answerOracle(built, 'answer: 1 | Per line');
        const decision = await deciding;

        // Assert
        expect(decision).toEqual({ kind: 'answered', optionId: 'choice:0', by: 'Marta' });
      });

      it('gives the agent the option the director picks while the question waits', async () => {
        // Arrange
        const built = office();
        await built.tasks.save(aTask({ status: 'working', runMode: 'streamlined' }));
        await built.journal.load();

        // Act
        const asking = built.permissions.ask('task-1', QUESTION, 'none');
        await answerOracle(built, 'answer: 1 | Per line');
        const decision = await asking;

        // Assert
        expect({ decision, status: built.journal.get('task-1')?.status }).toEqual({
          decision: { outcome: 'selected', optionId: 'choice:0' },
          status: 'working',
        });
      });
    });

    describe('error handling', () => {
      it('passes without a recommendation when it passes, names no option, or names more than one', async () => {
        // Arrange
        const built = office();
        const decisions = [];

        // Act
        for (const answer of [
          'pass: 1',
          'answer: 1 | Ask the user',
          'answer: 1 | Per line or per invoice',
        ]) {
          const deciding = built.lead.answerMidTurn(
            aTask({ id: `t-${decisions.length}` }),
            QUESTION,
          );
          await answerOracle(built, answer);
          decisions.push(await deciding);
        }

        // Assert
        expect(decisions).toEqual([{ kind: 'user' }, { kind: 'user' }, { kind: 'user' }]);
      });

      it('leaves the question to the user without a director, for the director’s own task, and when its model fails', async () => {
        // Arrange
        const built = office();
        const noModel = office();
        await noModel.agentTypes.save({ ...REVIEWER, harnessId: 'gone' });

        // Act
        const decisions = [
          await built.lead.answerMidTurn(
            aTask({ floorId: 'floor-2', staffId: 'staff-3' }),
            QUESTION,
          ),
          await built.lead.answerMidTurn(aTask({ staffId: 'staff-2' }), QUESTION),
          await noModel.lead.answerMidTurn(aTask(), QUESTION),
        ];

        // Assert
        expect({ decisions, asked: built.oracleRuntime.sessions.length }).toEqual({
          decisions: [{ kind: 'user' }, { kind: 'user' }, { kind: 'user' }],
          asked: 0,
        });
      });

      it('leaves the question to the user when its briefing cannot be written, and answers the next one', async () => {
        // Arrange
        const built = office();
        vi.spyOn(built.taskCardBoard, 'cardsOf').mockRejectedValueOnce(new Error('disk'));

        // Act
        const first = await built.lead.answerMidTurn(aTask(), QUESTION);
        const deciding = built.lead.answerMidTurn(aTask(), QUESTION);
        await answerOracle(built, 'answer: 1 | Per line');
        const second = await deciding;

        // Assert
        expect({ first, second }).toEqual({
          first: { kind: 'user' },
          second: { kind: 'answered', optionId: 'choice:0', by: 'Marta' },
        });
      });

      it('leaves a question with only refusals to pick to the user, without asking the director', async () => {
        // Arrange
        const built = office();
        const refusals = {
          ...QUESTION,
          options: QUESTION.options.filter((o) => o.id === 'decline'),
        };

        // Act
        const decision = await built.lead.answerMidTurn(aTask(), refusals);

        // Assert
        expect({
          decision,
          asked: built.oracleRuntime.sessions.length,
          log: built.lead.list(),
        }).toEqual({ decision: { kind: 'user' }, asked: 0, log: [] });
      });

      it('leaves the fourth answer in a row to the user, counting turn-end and mid-turn answers together', async () => {
        // Arrange
        const built = office();
        const answers = [];

        // Act
        for (const [index, midTurn] of [true, false, true].entries()) {
          const deciding = midTurn
            ? built.lead.answerMidTurn(aTask(), QUESTION)
            : built.lead.answer(aTask(), 'reply', QUESTIONS);
          await answerOracle(built, 'answer: 1 | Per line\nanswer: 2 | Yes');
          answers.push([index, (await deciding).kind]);
        }
        const fourth = await built.lead.answerMidTurn(aTask(), QUESTION);

        // Assert
        expect({ answers, fourth, last: built.lead.list()[0]?.kind }).toEqual({
          answers: [
            [0, 'answered'],
            [1, 'answered'],
            [2, 'answered'],
          ],
          fourth: { kind: 'user' },
          last: 'passed',
        });
      });

      it('leaves a waiting question as it is on a floor without a director', async () => {
        // Arrange
        const built = office(null);
        await built.tasks.save(aTask({ status: 'working' }));
        await built.journal.load();

        // Act
        void built.permissions.ask('task-1', QUESTION, 'none');
        await flush();
        await flush();

        // Assert
        expect({
          waiting: built.journal.get('task-1')?.pendingPermission?.options,
          asked: built.oracleRuntime.sessions.length,
        }).toEqual({ waiting: QUESTION.options, asked: 0 });
      });
    });
  });

  describe('the contradiction check', () => {
    async function checking(change: SpecChange, lead: string | null = 'staff-2') {
      const built = testOffice({
        ...officeOptions(lead),
        spec: [CHECKOUT, SHIPPING, REFUNDS],
        specChanges: [change],
      });
      await built.spec.load();
      await built.specChanges.load();
      return built;
    }

    describe('happy path', () => {
      it('asks the director once with the capabilities the change touches, and keeps the contradictions of scenarios it does not change', async () => {
        // Arrange
        const built = await checking(aChange());

        // Act
        const asking = built.lead.contradiction(aTask(), aChange());
        await answerOracle(
          built,
          'CONTRADICTS scn-7: receipts would stop\nCONTRADICTS scn-1: the change rewrites it',
        );
        const found = await asking;

        // Assert
        const prompt = built.oracleRuntime.sessions[0]?.prompts[0] ?? '';
        expect({
          found,
          asked: built.oracleRuntime.sessions.length,
          harness: built.oracleRuntime.requests[0]?.harness.id,
          persona: prompt.includes('You are Marta, the lead of the floor "orders-api".'),
          change: prompt.includes(models.specChangeText.describe(aChange())),
          touched: prompt.includes(
            `${models.specText.capabilityText(SHIPPING)}\n\n${models.specText.capabilityText(CHECKOUT)}`,
          ),
          untouched: prompt.includes('Refunds'),
        }).toEqual({
          found: [
            {
              scenario: { id: 'scn-7', when: 'an order is paid', then: 'a receipt is sent' },
              why: 'receipts would stop',
            },
          ],
          asked: 1,
          harness: 'harness-2',
          persona: true,
          change: true,
          touched: true,
          untouched: false,
        });
      });
    });

    describe('error handling', () => {
      it('asks nothing about a change that only adds to new capabilities, or on a floor without a director', async () => {
        // Arrange
        const onlyNew = aChange({ deltas: ONLY_NEW });
        const withNew = await checking(onlyNew);
        const withoutDirector = await checking(aChange(), null);

        // Act
        const found = [
          await withNew.lead.contradiction(aTask(), onlyNew),
          await withoutDirector.lead.contradiction(aTask(), aChange()),
        ];

        // Assert
        expect({
          found,
          asked: [withNew, withoutDirector].map((each) => each.oracleRuntime.sessions.length),
        }).toEqual({ found: [[], []], asked: [0, 0] });
      });

      it('gives its turn up without asking the model when the change was replaced or its capabilities went while it waited in line', async () => {
        // Arrange
        const earlier = aChange({ updatedAt: '2026-01-01T00:00:00.000Z' });
        const replaced = await checking(earlier);
        const emptied = await checking(earlier);
        const blocking = [replaced, emptied].map((each) =>
          each.lead.answer(aTask(), 'reply', QUESTIONS),
        );
        await vi.waitFor(() =>
          expect([replaced, emptied].map((each) => each.oracleRuntime.sessions.length)).toEqual([
            1, 1,
          ]),
        );

        // Act
        const checks = [
          replaced.lead.contradiction(aTask(), earlier),
          emptied.lead.contradiction(aTask(), earlier),
        ];
        await replaced.specChanges.intend(aTask(), [
          { kind: 'remove', requirement: 'req-2', why: 'Receipts go by email now.' },
        ]);
        await emptied.spec.removeCapability('cap-1');
        await emptied.spec.removeCapability('cap-2');
        await answerOracle(replaced, 'pass: 1\npass: 2');
        await answerOracle(emptied, 'pass: 1\npass: 2');
        await Promise.all(blocking);
        const found = await Promise.all(checks);

        // Assert
        expect({
          found,
          asked: [replaced, emptied].map((each) => each.oracleRuntime.sessions.length),
        }).toEqual({ found: [[], []], asked: [1, 1] });
      });

      it('finds nothing when the model cannot answer, and asks on the office’s harness when the director’s type is gone', async () => {
        // Arrange
        const failing = await checking(aChange());
        await failing.agentTypes.save({ ...REVIEWER, harnessId: 'gone' });
        const typeless = await checking(aChange());
        await typeless.staff.save({ ...MARTA, agentTypeId: 'gone' });

        // Act
        const failed = await failing.lead.contradiction(aTask(), aChange());
        const asking = typeless.lead.contradiction(aTask(), aChange());
        await answerOracle(typeless, 'NONE');
        const none = await asking;

        // Assert
        expect({
          failed,
          none,
          harness: typeless.oracleRuntime.requests[0]?.harness.id,
        }).toEqual({ failed: [], none: [], harness: 'harness-1' });
      });
    });
  });
});
