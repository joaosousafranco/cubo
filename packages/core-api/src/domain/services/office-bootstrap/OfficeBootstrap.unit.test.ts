import { aFloor, anAgentType, aStaffMember, aTask } from '../../../../test/builders';
import { EARLIER_BUILT_IN_TYPES_AS_SHIPPED as EARLIER } from '../../../../test/fixtures/earlierBuiltInTypes';
import { testOffice } from '../../../../test/TestOffice';
import { TEST_NOW } from '../../../../test/TestSystem';
import type { AgentType } from '../../models/AgentType';
import {
  BUILT_IN_AGENT_TYPES,
  EARLIER_BUILT_IN_TYPES,
  FLOOR_DIRECTOR_TYPE_ID,
} from '../../models/BuiltInAgentTypes';
import { BUILT_IN_HARNESSES, CLAUDE_CODE_HARNESS_ID } from '../../models/BuiltInHarnesses';
import { Fingerprint } from '../../models/Fingerprint';
import { StorageFailure } from '../../models/StorageFailure';

const STORAGE = new StorageFailure('disk full');
const director = (): AgentType => {
  const shipped = BUILT_IN_AGENT_TYPES.find((type) => type.id === FLOOR_DIRECTOR_TYPE_ID);
  if (!shipped) throw new Error('the floor director is not shipped');
  return shipped;
};

describe('OfficeBootstrap', () => {
  describe('happy path', () => {
    it('seeds the built-in harnesses and agent types on the first run', async () => {
      const office = testOffice({ harnesses: [], agentTypes: [] });

      await office.bootstrap.seed();

      expect(office.harnesses.all()).toEqual(BUILT_IN_HARNESSES);
      expect(office.agentTypes.all()).toEqual(BUILT_IN_AGENT_TYPES);
    });

    it('refreshes built-in harnesses but keeps their probe and environment', async () => {
      const builtIn = BUILT_IN_HARNESSES[0]!;
      const probe = {
        agentName: 'x',
        models: [],
        modes: [],
        authMethods: [],
        supportsResume: true,
        needsSignIn: false,
        probedAt: TEST_NOW,
      };
      const office = testOffice({
        harnesses: [{ ...builtIn, name: 'Old name', env: { CLAUDE_CONFIG_DIR: '/tmp/c' }, probe }],
      });

      await office.bootstrap.seed();

      expect(office.harnesses.find(builtIn.id)).toEqual({
        ...builtIn,
        env: { CLAUDE_CONFIG_DIR: '/tmp/c' },
        probe,
      });
    });

    it('leaves the agent types alone once every built-in was seeded', async () => {
      // Arrange
      const seeds = BUILT_IN_AGENT_TYPES.map((type) => ({ id: type.id }));
      const office = testOffice({ typeSeeds: seeds });

      // Act
      await office.bootstrap.seed();

      // Assert
      expect({ types: office.agentTypes.all(), seeds: office.typeSeeds.all() }).toEqual({
        types: [anAgentType(), director()],
        seeds,
      });
    });

    it('re-creates the floor director type when it was removed', async () => {
      // Arrange
      const office = testOffice({
        agentTypes: [anAgentType()],
        typeSeeds: BUILT_IN_AGENT_TYPES.map((type) => ({ id: type.id })),
      });

      // Act
      await office.bootstrap.seed();

      // Assert
      expect(office.agentTypes.find(FLOOR_DIRECTOR_TYPE_ID)).toEqual(director());
    });

    it('always overwrites the floor director type with the shipped one', async () => {
      // Arrange
      const office = testOffice({
        agentTypes: [{ ...director(), instructions: 'Something else.', model: 'big' }],
        typeSeeds: BUILT_IN_AGENT_TYPES.map((type) => ({ id: type.id })),
      });

      // Act
      await office.bootstrap.seed();

      // Assert
      expect(office.agentTypes.find(FLOOR_DIRECTOR_TYPE_ID)).toEqual(director());
    });

    it('writes down the built-ins it seeds on the first run', async () => {
      // Arrange
      const office = testOffice({ agentTypes: [] });

      // Act
      await office.bootstrap.seed();

      // Assert
      expect(office.typeSeeds.all()).toEqual(BUILT_IN_AGENT_TYPES.map((type) => ({ id: type.id })));
    });

    it('seeds the documentation-producer into an existing office that predates it', async () => {
      // Arrange
      const office = testOffice({
        agentTypes: BUILT_IN_AGENT_TYPES.filter((type) => type.id !== 'documentation-producer'),
        typeSeeds: BUILT_IN_AGENT_TYPES.filter((type) => type.id !== 'documentation-producer').map(
          (type) => ({
            id: type.id,
          }),
        ),
      });

      // Act
      const [, failure] = await office.bootstrap.seed();

      // Assert
      expect({
        failure,
        type: office.agentTypes.find('documentation-producer'),
        seeded: office.typeSeeds.all().some((seed) => seed.id === 'documentation-producer'),
      }).toEqual({ failure: undefined, type: current('documentation-producer'), seeded: true });
    });

    it('seeds the four security types into an existing office that predates them, and not one the user removed', async () => {
      // Arrange
      const security = [
        'security-architect',
        'backend-security-engineer',
        'frontend-security-engineer',
        'supply-chain-security-engineer',
      ];
      const before = BUILT_IN_AGENT_TYPES.filter((type) => !security.includes(type.id));
      const office = testOffice({
        agentTypes: before,
        typeSeeds: [...before.map((type) => ({ id: type.id })), { id: 'security-architect' }],
      });

      // Act
      const [, failure] = await office.bootstrap.seed();

      // Assert
      expect({
        failure,
        types: security.map((id) => office.agentTypes.find(id)),
        seeded: security.map((id) => office.typeSeeds.all().some((seed) => seed.id === id)),
      }).toEqual({
        failure: undefined,
        types: [
          undefined,
          current('backend-security-engineer'),
          current('frontend-security-engineer'),
          current('supply-chain-security-engineer'),
        ],
        seeded: [true, true, true, true],
      });
    });

    it('seeds the Product Marketer into an existing office that predates it, and not when the user removed it', async () => {
      // Arrange
      const before = BUILT_IN_AGENT_TYPES.filter((type) => type.id !== 'product-marketer');
      const office = testOffice({
        agentTypes: before,
        typeSeeds: before.map((type) => ({ id: type.id })),
      });
      const removed = testOffice({
        agentTypes: before,
        typeSeeds: [...before.map((type) => ({ id: type.id })), { id: 'product-marketer' }],
      });

      // Act
      const [, failure] = await office.bootstrap.seed();
      await removed.bootstrap.seed();

      // Assert
      expect({
        failure,
        type: office.agentTypes.find('product-marketer'),
        seeded: office.typeSeeds.all().some((seed) => seed.id === 'product-marketer'),
        removed: removed.agentTypes.find('product-marketer'),
      }).toEqual({
        failure: undefined,
        type: current('product-marketer'),
        seeded: true,
        removed: undefined,
      });
    });

    it('seeds a built-in added in a later version once, and not one the user removed', async () => {
      // Arrange
      const office = testOffice({
        agentTypes: [current('software-engineer')],
        typeSeeds: [{ id: 'software-engineer' }, { id: 'code-reviewer' }],
      });

      // Act
      await office.bootstrap.seed();

      // Assert
      expect(
        office.agentTypes
          .all()
          .map((type) => type.id)
          .sort(),
      ).toEqual(
        BUILT_IN_AGENT_TYPES.map((type) => type.id)
          .filter((id) => id !== 'code-reviewer')
          .sort(),
      );
    });
  });

  const current = (id: string) => BUILT_IN_AGENT_TYPES.find((type) => type.id === id)!;
  /** On a harness the user picked, so seeding does not move it to any harness first. */
  const onOther = (type: AgentType): AgentType => ({ ...type, harnessId: 'h2' });
  const shipped = (id: string, version: number): AgentType => {
    const old = EARLIER.find((type) => type.id === id)!;
    return {
      ...old,
      instructions: version === 0 ? old.instructions : old.instructions.slice(0, version),
    };
  };

  describe('built-in upgrades', () => {
    it('brings a built-in still as an earlier office shipped it up to date, keeping what the user chose', async () => {
      // Arrange
      const owner = { ...shipped('product-owner', 0), skills: ['mine'], harnessId: 'h2' };
      const edited = { ...shipped('business-analyst', 0), instructions: 'My own way.' };
      const office = testOffice({
        agentTypes: [owner, edited],
        typeSeeds: BUILT_IN_AGENT_TYPES.map((type) => ({ id: type.id })),
      });

      // Act
      const [, failure] = await office.bootstrap.seed();

      // Assert
      expect({ failure, types: office.agentTypes.all() }).toEqual({
        failure: undefined,
        types: [
          { ...current('product-owner'), skills: ['mine'], harnessId: 'h2' },
          { ...edited, harnessId: undefined },
          director(),
        ],
      });
    });

    it('brings the types that got security lines up to date when as shipped, and keeps an edited one', async () => {
      // Arrange: each type as the office shipped it before its security line.
      const added: Record<string, string> = {
        'unit-director': 'security risk',
        'business-analyst': 'security requirements and the abuse cases',
        'software-engineer': 'secure defaults',
        'code-reviewer': 'critical or high finding',
        'automation-qa': 'negative tests',
        'customer-success': 'pretexting',
      };
      const before = (id: string): AgentType => ({
        ...current(id),
        instructions: current(id)
          .instructions.split('\n')
          .filter(
            (line) =>
              !line.includes(added[id]!) &&
              !line.includes('deeper security look') &&
              !line.includes('security advisory'),
          )
          .join('\n'),
      });
      const ids = Object.keys(added);
      const edited = { ...before('code-reviewer'), instructions: 'My own way.' };
      const office = testOffice({
        agentTypes: [...ids.filter((id) => id !== 'code-reviewer').map(before), edited].map(
          onOther,
        ),
        typeSeeds: BUILT_IN_AGENT_TYPES.map((type) => ({ id: type.id })),
      });

      // Act
      const [, failure] = await office.bootstrap.seed();

      // Assert
      expect({
        failure,
        upgraded: ids
          .filter((id) => id !== 'code-reviewer')
          .map(
            (id) =>
              office.agentTypes.all().find((type) => type.id === id)?.instructions ===
              current(id).instructions,
          ),
        kept: office.agentTypes.all().find((type) => type.id === 'code-reviewer')?.instructions,
      }).toEqual({
        failure: undefined,
        upgraded: [true, true, true, true, true],
        kept: 'My own way.',
      });
    });

    it('brings the product owner and the tech lead up to date from their text as shipped before the security lines, and keeps an edited one', async () => {
      // Arrange: each type as the office shipped it at 1978386, found by taking the security words out of today's text.
      const asBefore = (type: AgentType): AgentType => {
        const lines = type.instructions
          .split('\n')
          .filter(
            (line) =>
              !line.includes('A design that crosses a trust boundary') &&
              !line.includes('(`threat-model`).') &&
              !line.includes('A security measure with a cost'),
          )
          .map((line) =>
            line
              .replace(/ A change that touches authentication.*?look there first\./, '')
              .replace(
                / When the change alters who may do what.*?a supply-chain-security-engineer\./s,
                '',
              )
              .replace('; a design that crosses a trust boundary → a security-architect too.', '.'),
          );
        return { ...type, instructions: lines.join('\n') };
      };
      const fingerprints = new Fingerprint();
      const owner = onOther(asBefore(current('product-owner')));
      const lead = onOther(asBefore(current('tech-lead')));
      const edited = { ...onOther(current('tech-lead')), instructions: 'My own way.' };
      const office = testOffice({
        agentTypes: [owner, lead],
        typeSeeds: BUILT_IN_AGENT_TYPES.map((type) => ({ id: type.id })),
      });
      const editedOffice = testOffice({
        agentTypes: [edited],
        typeSeeds: BUILT_IN_AGENT_TYPES.map((type) => ({ id: type.id })),
      });

      // Act
      const [, failure] = await office.bootstrap.seed();
      await editedOffice.bootstrap.seed();

      // Assert
      const known = (type: AgentType) =>
        EARLIER_BUILT_IN_TYPES[type.id]?.includes(
          fingerprints.fingerprint(`${type.description}\n${type.instructions}`),
        );
      expect({
        failure,
        asShipped: [known(owner), known(lead)],
        owner: office.agentTypes.find('product-owner')?.instructions,
        lead: office.agentTypes.find('tech-lead')?.instructions,
        kept: editedOffice.agentTypes.find('tech-lead')?.instructions,
      }).toEqual({
        failure: undefined,
        asShipped: [true, true],
        owner: current('product-owner').instructions,
        lead: current('tech-lead').instructions,
        kept: 'My own way.',
      });
    });

    it('brings the product owner and the tech lead up to date from their text before the security routing, and keeps an edited one', async () => {
      // Arrange: each type as the office shipped it before the routing lines, found by taking those words out.
      const asBefore = (type: AgentType): AgentType => ({
        ...type,
        instructions: type.instructions
          .replace(
            / When the change alters who may do what.*?a supply-chain-security-engineer\./s,
            '',
          )
          .replace('; a design that crosses a trust boundary → a security-architect too.', '.')
          .replace('(`threat-model`) or a security-architect.', '(`threat-model`).'),
      });
      const fingerprints = new Fingerprint();
      const owner = onOther(asBefore(current('product-owner')));
      const lead = onOther(asBefore(current('tech-lead')));
      const edited = { ...onOther(current('product-owner')), instructions: 'My own way.' };
      const office = testOffice({
        agentTypes: [owner, lead],
        typeSeeds: BUILT_IN_AGENT_TYPES.map((type) => ({ id: type.id })),
      });
      const editedOffice = testOffice({
        agentTypes: [edited],
        typeSeeds: BUILT_IN_AGENT_TYPES.map((type) => ({ id: type.id })),
      });
      const print = (type: AgentType) =>
        fingerprints.fingerprint(`${type.description}\n${type.instructions}`);

      // Act
      await office.bootstrap.seed();
      await editedOffice.bootstrap.seed();

      // Assert
      expect({
        prints: [print(owner), print(lead)],
        owner: office.agentTypes.find('product-owner')?.instructions,
        lead: office.agentTypes.find('tech-lead')?.instructions,
        kept: editedOffice.agentTypes.find('product-owner')?.instructions,
      }).toEqual({
        prints: ['035020fa', '1eeb4d1a'],
        owner: current('product-owner').instructions,
        lead: current('tech-lead').instructions,
        kept: 'My own way.',
      });
    });

    it('reports a storage failure while bringing a built-in up to date', async () => {
      // Arrange
      const office = testOffice({
        agentTypes: [onOther(shipped('product-owner', 0))],
        typeSeeds: [{ id: 'x' }],
      });
      office.agentTypes.failOn('save', STORAGE);

      // Act
      const [, failure] = await office.bootstrap.seed();

      // Assert
      expect(failure).toEqual(STORAGE);
    });
  });

  describe('built-ins another took the place of', () => {
    it('moves one still as shipped to its successor, with what names it, keeping what the user chose', async () => {
      // Arrange
      const developer = {
        ...shipped('developer', 0),
        skills: ['mine', 'delegate-work'],
        model: 'tier:pro',
      };
      const office = testOffice({
        agentTypes: [developer, shipped('tester', 0)],
        staff: [aStaffMember({ agentTypeId: 'developer' })],
        floors: [
          aFloor({
            departments: [{ id: 'd', name: 'QA', color: 'amber', defaultAgentTypeId: 'tester' }],
          }),
        ],
        tasks: [aTask({ agentTypeId: 'developer' })],
      });

      // Act
      const [, failure] = await office.bootstrap.seed();

      // Assert
      const engineer = office.agentTypes.find('software-engineer');
      expect({
        failure,
        gone: office.agentTypes
          .all()
          .filter((type) => type.id === 'developer' || type.id === 'tester'),
        engineer: {
          title: engineer?.title,
          model: engineer?.model,
          skills: engineer?.skills?.slice(0, 2),
        },
        staff: office.staff.all().map((member) => member.agentTypeId),
        department: office.floors.all()[0]?.departments[0]?.defaultAgentTypeId,
        task: office.tasks.all()[0]?.agentTypeId,
      }).toEqual({
        failure: undefined,
        gone: [],
        engineer: {
          title: 'Software Engineer',
          model: 'tier:pro',
          skills: ['mine', 'delegate-work'],
        },
        staff: ['software-engineer'],
        department: 'automation-qa',
        task: 'software-engineer',
      });
    });

    it('keeps one the user changed as their own type, its people with it, and adds the successor', async () => {
      // Arrange
      const writer = { ...shipped('writer', 0), instructions: 'Write my way.' };
      const office = testOffice({
        agentTypes: [writer],
        staff: [aStaffMember({ agentTypeId: 'writer' })],
      });

      // Act
      await office.bootstrap.seed();

      // Assert
      expect({
        writer: office.agentTypes.find('writer'),
        success: office.agentTypes.find('customer-success')?.builtIn,
        staff: office.staff.all().map((member) => member.agentTypeId),
      }).toEqual({
        writer: { ...writer, harnessId: undefined, builtIn: false },
        success: true,
        staff: ['writer'],
      });
    });

    it('does not bring back a successor whose type the user had removed, nor the product owner', async () => {
      // Arrange
      const office = testOffice({ agentTypes: [shipped('developer', 0)] });

      // Act
      await office.bootstrap.seed();

      // Assert
      expect(
        office.agentTypes
          .all()
          .map((type) => type.id)
          .sort(),
      ).toEqual([
        'backend-security-engineer',
        'business-analyst',
        'documentation-producer',
        'floor-director',
        'frontend-security-engineer',
        'functional-qa',
        'product-marketer',
        'security-architect',
        'software-engineer',
        'supply-chain-security-engineer',
        'unit-director',
      ]);
    });

    it('leaves a successor already there as it is', async () => {
      // Arrange
      const mine = { ...current('software-engineer'), description: 'Mine.' };
      const office = testOffice({
        agentTypes: [shipped('developer', 0), mine],
        typeSeeds: [{ id: 'x' }],
      });

      // Act
      await office.bootstrap.seed();

      // Assert
      expect(office.agentTypes.all()).toEqual([
        mine,
        ...BUILT_IN_AGENT_TYPES.filter((type) => type.id !== mine.id),
      ]);
    });

    it.each([
      ['save', 'agentTypes'],
      ['remove', 'agentTypes'],
      ['list', 'staff'],
    ] as const)(
      'reports a storage failure from %s on %s while moving',
      async (operation, repository) => {
        // Arrange
        const office = testOffice({ agentTypes: [onOther(shipped('developer', 0))] });
        office[repository].failOn(operation, STORAGE);

        // Act
        const [, failure] = await office.bootstrap.seed();

        // Assert
        expect(failure).toEqual(STORAGE);
      },
    );

    it('reports a storage failure while keeping a changed one as the user’s own', async () => {
      // Arrange
      const office = testOffice({
        agentTypes: [onOther({ ...shipped('developer', 0), instructions: 'Mine.' })],
      });
      office.agentTypes.failOn('save', STORAGE);

      // Act
      const [, failure] = await office.bootstrap.seed();

      // Assert
      expect(failure).toEqual(STORAGE);
    });
  });

  describe('built-ins on any harness', () => {
    const allSeeded = BUILT_IN_AGENT_TYPES.map((type) => ({ id: type.id }));

    it('moves a built-in still on the harness it shipped with to any harness, and nothing else', async () => {
      // Arrange
      const engineer = {
        ...current('software-engineer'),
        harnessId: CLAUDE_CODE_HARNESS_ID,
        model: 'tier:pro',
      };
      const reviewer = { ...current('code-reviewer'), harnessId: 'h2' };
      const mine = anAgentType({ id: 'mine', builtIn: false, harnessId: CLAUDE_CODE_HARNESS_ID });
      const office = testOffice({ agentTypes: [engineer, reviewer, mine], typeSeeds: allSeeded });

      // Act
      const [, failure] = await office.bootstrap.seed();

      // Assert
      expect({ failure, types: office.agentTypes.all() }).toEqual({
        failure: undefined,
        types: [{ ...current('software-engineer'), model: 'tier:pro' }, reviewer, mine, director()],
      });
    });

    it('leaves the office as it is when it seeds again', async () => {
      // Arrange
      const office = testOffice({
        agentTypes: [
          { ...shipped('developer', 0), harnessId: CLAUDE_CODE_HARNESS_ID },
          shipped('tester', 0),
        ],
      });
      await office.bootstrap.seed();
      const once = office.agentTypes.all();

      // Act
      const [, failure] = await office.bootstrap.seed();

      // Assert
      expect({ failure, types: office.agentTypes.all() }).toEqual({
        failure: undefined,
        types: once,
      });
    });

    it.each([
      [CLAUDE_CODE_HARNESS_ID, undefined],
      ['h2', 'h2'],
    ])(
      'gives the successor of a built-in on %s the harness %s',
      async (harnessId, successorHarness) => {
        // Arrange
        const office = testOffice({ agentTypes: [{ ...shipped('developer', 0), harnessId }] });

        // Act
        await office.bootstrap.seed();

        // Assert
        expect(office.agentTypes.find('software-engineer')?.harnessId).toBe(successorHarness);
      },
    );

    it('brings a built-in still as an earlier office shipped it up to date and onto any harness', async () => {
      // Arrange
      const office = testOffice({
        agentTypes: [shipped('product-owner', 0)],
        typeSeeds: allSeeded,
      });

      // Act
      await office.bootstrap.seed();

      // Assert
      expect(office.agentTypes.all()).toEqual([
        { ...current('product-owner'), skills: undefined },
        director(),
      ]);
    });

    it('reports a storage failure while moving a built-in to any harness', async () => {
      // Arrange
      const engineer = { ...current('software-engineer'), harnessId: CLAUDE_CODE_HARNESS_ID };
      const office = testOffice({ agentTypes: [engineer], typeSeeds: allSeeded });
      office.agentTypes.failOn('save', STORAGE);

      // Act
      const [, failure] = await office.bootstrap.seed();

      // Assert
      expect(failure).toEqual(STORAGE);
    });
  });

  describe('error handling', () => {
    it.each([
      ['harnesses', 'list'],
      ['harnesses', 'save'],
      ['agentTypes', 'list'],
      ['agentTypes', 'save'],
      ['typeSeeds', 'list'],
      ['typeSeeds', 'save'],
    ] as const)('reports a storage failure from %s.%s', async (repository, operation) => {
      const office = testOffice({ agentTypes: [] });
      office[repository].failOn(operation, STORAGE);

      const [, failure] = await office.bootstrap.seed();

      expect(failure).toEqual(STORAGE);
    });
  });
});
