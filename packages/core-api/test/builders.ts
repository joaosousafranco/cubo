import type { AgentType } from '../src/domain/models/AgentType';
import type { Design } from '../src/domain/models/Design';
import type { Floor } from '../src/domain/models/Floor';
import type { Harness } from '../src/domain/models/Harness';
import type { StaffMember } from '../src/domain/models/StaffMember';
import type { Task } from '../src/domain/models/Task';
import { TEST_NOW } from './TestSystem';

export function aTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 'task-1',
    floorId: 'floor-1',
    staffId: 'staff-1',
    agentTypeId: 'software-engineer',
    harnessId: 'harness-1',
    title: 'Fix the bug',
    prompt: 'Fix the bug',
    runMode: 'manual',
    status: 'queued',
    createdAt: TEST_NOW,
    updatedAt: TEST_NOW,
    turns: 0,
    queuedMessages: [],
    plan: [],
    ...overrides,
  };
}

export function aFloor(overrides: Partial<Floor> = {}): Floor {
  return {
    id: 'floor-1',
    name: 'orders-api',
    path: '/work/orders-api',
    departments: [
      {
        id: 'dep-1',
        name: 'Engineering',
        color: 'violet',
        defaultAgentTypeId: 'software-engineer',
      },
    ],
    createdAt: TEST_NOW,
    ...overrides,
  };
}

export function aStaffMember(overrides: Partial<StaffMember> = {}): StaffMember {
  return {
    id: 'staff-1',
    floorId: 'floor-1',
    departmentId: 'dep-1',
    name: 'Rita',
    look: { skin: 0, hair: 0, hairStyle: 0, shirt: 0, accessory: 0 },
    agentTypeId: 'software-engineer',
    notes: '',
    hiredAt: TEST_NOW,
    autoHired: false,
    ...overrides,
  };
}

export function anAgentType(overrides: Partial<AgentType> = {}): AgentType {
  return {
    id: 'software-engineer',
    title: 'Software Engineer',
    description: 'Builds things',
    instructions: 'Write tests first.',
    harnessId: 'harness-1',
    defaultRunMode: 'manual',
    builtIn: true,
    ...overrides,
  };
}

/** A type that picks no harness of its own: its people run on the office's. */
export function anAnyHarnessAgentType(overrides: Partial<AgentType> = {}): AgentType {
  const { harnessId: _harness, ...type } = anAgentType(overrides);
  return type;
}

export function aHarness(overrides: Partial<Harness> = {}): Harness {
  return {
    id: 'harness-1',
    name: 'Fake',
    description: '',
    launch: { kind: 'command', command: 'fake-agent', args: [] },
    env: {},
    modeMap: { manual: 'default', plan: 'plan' },
    builtIn: false,
    ...overrides,
  };
}

/** A mock-up with two options, the second of two screens, drawn by Rita on task-1. */
/** A deck of three slides: the first points to option B of `aDesign()`, the second to the mock-up only. */
export function aDeck(overrides: Partial<Design> = {}): Design {
  return aDesign({
    id: 'deck-1',
    kind: 'deck',
    title: 'Plan',
    options: [],
    slides: [
      {
        id: 'slide-1',
        title: 'Checkout',
        html: '<h1>Checkout</h1>',
        notes: 'Say why.',
        mockup: { designId: 'design-1', optionId: 'b', screenId: 's2' },
      },
      {
        id: 'slide-2',
        title: 'Rollout',
        html: '<h1>Rollout</h1>',
        mockup: { designId: 'design-1' },
      },
      { id: 'slide-3', title: 'Risks & "gaps"', html: '<h1>Risks</h1>' },
    ],
    ...overrides,
  });
}

export function aDesign(overrides: Partial<Design> = {}): Design {
  return {
    id: 'design-1',
    floorId: 'floor-1',
    kind: 'mockup',
    title: 'Checkout',
    taskId: 'task-1',
    by: 'Rita',
    options: [
      { id: 'a', label: 'One page', screens: [{ id: 's1', title: 'Cart', html: '<p>Cart</p>' }] },
      {
        id: 'b',
        label: 'Steps',
        summary: 'A step per page.',
        screens: [
          { id: 's1', title: 'Cart', html: '<p>Cart B</p>' },
          { id: 's2', title: 'Pay', html: '<p>Pay B</p>' },
        ],
      },
    ],
    slides: [],
    version: 1,
    createdAt: TEST_NOW,
    updatedAt: TEST_NOW,
    ...overrides,
  };
}
