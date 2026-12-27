import type { Notice, NoticeBody } from '@cubo/contract/contract/Notices';
import type {
  AgentTypeProposalView,
  AgentTypeView,
  AppView,
  DesignView,
  FloorView,
  HarnessView,
  KeptScriptView,
  NotebookEntryView,
  OfficeSnapshot,
  RuleView,
  SkillProposalView,
  StaffMemberView,
  TaskView,
} from '@cubo/contract/contract/OfficeSnapshot';
import type { UsageReportView } from '@cubo/contract/contract/Usage';
import type { AppStateMark } from '@cubo/contract/kernel/Apps';
import { DEFAULT_COMPACTION } from '@cubo/contract/kernel/Compaction';
import type { SpecCapabilityView, SpecChangeView } from '@cubo/contract/kernel/Spec';
import type { ToolProposalView } from '@cubo/contract/kernel/ToolsForScripts';
import type { TranscriptEntry } from '@cubo/contract/kernel/Transcript';

export const NOW = '2026-12-11T10:00:00.000Z';

export function aFloor(overrides: Partial<FloorView> = {}): FloorView {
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
    createdAt: NOW,
    ...overrides,
  };
}

export function aPerson(overrides: Partial<StaffMemberView> = {}): StaffMemberView {
  return {
    id: 'staff-1',
    floorId: 'floor-1',
    departmentId: 'dep-1',
    name: 'Ada',
    look: { skin: 1, hair: 2, hairStyle: 3, shirt: 4, accessory: 1 },
    agentTypeId: 'software-engineer',
    notes: '',
    hiredAt: NOW,
    autoHired: false,
    ...overrides,
  };
}

export function anAgentType(overrides: Partial<AgentTypeView> = {}): AgentTypeView {
  return {
    id: 'software-engineer',
    title: 'Software Engineer',
    description: 'Builds things.',
    instructions: 'Write good code.',
    harnessId: 'claude-code',
    defaultRunMode: 'manual',
    builtIn: true,
    ...overrides,
  };
}

export function anAgentTypeProposal(
  overrides: Partial<AgentTypeProposalView> = {},
): AgentTypeProposalView {
  return {
    ...anAgentType({ id: 'doc-writer', title: 'Doc Writer', builtIn: false }),
    proposal: { taskId: 'task-1', taskTitle: 'Fix the VAT rounding', name: 'Ada' },
    ...overrides,
  };
}

export function aSkillProposal(overrides: Partial<SkillProposalView> = {}): SkillProposalView {
  return {
    id: 'vat-rules',
    description: 'How VAT is rounded.',
    userInvocable: false,
    text: '---\nname: vat-rules\n---\nRound half up.',
    builtIn: false,
    proposal: { taskId: 'task-1', taskTitle: 'Fix the VAT rounding', name: 'Ada' },
    ...overrides,
  };
}

export function aHarness(overrides: Partial<HarnessView> = {}): HarnessView {
  return {
    id: 'claude-code',
    name: 'Claude Code',
    description: 'Claude through ACP.',
    launch: { kind: 'bundled', entry: 'claude-agent-acp' },
    envNames: [],
    modeMap: { manual: 'default', plan: 'plan' },
    builtIn: true,
    ...overrides,
  };
}

export function aTask(overrides: Partial<TaskView> = {}): TaskView {
  return {
    id: 'task-1',
    floorId: 'floor-1',
    staffId: 'staff-1',
    agentTypeId: 'software-engineer',
    harnessId: 'claude-code',
    title: 'Fix the VAT rounding',
    prompt: 'Fix the VAT rounding',
    runMode: 'manual',
    status: 'working',
    createdAt: NOW,
    updatedAt: NOW,
    turns: 1,
    queuedMessages: [],
    plan: [],
    ...overrides,
  };
}

export function aRule(overrides: Partial<RuleView> = {}): RuleView {
  return {
    id: 'rule-1',
    kind: 'check',
    title: 'Tests',
    text: 'npm test',
    builtIn: false,
    createdAt: NOW,
    ...overrides,
  };
}

export function aSnapshot(overrides: Partial<OfficeSnapshot> = {}): OfficeSnapshot {
  return {
    floors: [aFloor()],
    staff: [aPerson()],
    agentTypes: [anAgentType()],
    harnesses: [aHarness()],
    tasks: [],
    notices: [],
    settings: {
      maxWorking: 3,
      autoHire: true,
      defaultRunMode: 'manual',
      officeHarnessId: 'claude-code',
      teamwork: 'share',
      finishOnItsOwn: true,
      compaction: DEFAULT_COMPACTION,
    },
    terminals: [],
    browserTabs: [],
    floorChats: [],
    rules: [],
    acting: [],
    leadLog: [],
    connectors: [],
    eventSources: [],
    eventTriggerProposals: [],
    playbooks: [],
    skills: [],
    skillSources: [],
    apps: [],
    visitors: [],
    designs: [],
    notebook: [],
    spec: [],
    specChanges: [],
    scripts: [],
    tools: { tools: [] },
    toolProposals: [],
    agentTypeProposals: [],
    skillProposals: [],
    ...overrides,
  };
}

export function anEntry(overrides: Partial<NotebookEntryView> = {}): NotebookEntryView {
  return {
    id: 'note-1',
    floorId: 'floor-1',
    kind: 'convention',
    text: 'Money is kept in cents.',
    paths: [],
    source: { kind: 'you' },
    kept: true,
    uses: 0,
    createdAt: '2026-12-01T10:00:00.000Z',
    unused: false,
    broken: false,
    ...overrides,
  };
}

export function aCapability(overrides: Partial<SpecCapabilityView> = {}): SpecCapabilityView {
  return {
    id: 'capability-1',
    floorId: 'floor-1',
    name: 'Checkout',
    description: 'Turns a cart into a paid order.',
    requirements: [],
    kept: true,
    source: { kind: 'you' },
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    ...overrides,
  };
}

/** A top-level task's intended change: one requirement added to Checkout, with two scenarios and no marks yet. */
export function aSpecChange(overrides: Partial<SpecChangeView> = {}): SpecChangeView {
  return {
    taskId: 'task-1',
    floorId: 'floor-1',
    deltas: [
      {
        id: 'delta-1',
        kind: 'add',
        capability: 'Checkout',
        capabilityId: 'capability-1',
        title: 'A paid order is confirmed',
        statement: 'The shopper gets a confirmation once the payment is accepted.',
        scenarios: [
          { id: 'scenario-1', when: 'the payment is accepted', then: 'the order is confirmed' },
          { id: 'scenario-2', when: 'the payment is declined', then: 'the order stays open' },
        ],
      },
    ],
    marks: [],
    outdated: [],
    updatedAt: NOW,
    ...overrides,
  };
}

export function aToolProposal(overrides: Partial<ToolProposalView> = {}): ToolProposalView {
  return {
    id: 'tool-proposal-1',
    floorId: 'floor-1',
    tool: 'jq',
    why: 'To read the JSON of the orders.',
    instead: 'Use node.',
    evidence: 'Checked the formula.',
    taskIds: ['task-1'],
    state: 'pending',
    plan: {
      method: 'brew',
      command: 'brew install --formula homebrew/core/jq',
      packageId: 'jq',
      version: '1.7.1',
      pinned: false,
      source: 'homebrew/core',
      publisherVerified: false,
      scope: 'user',
      elevation: 'none',
      known: true,
      looksLike: [],
      managerSays: { description: 'Lightweight JSON processor' },
      digest: 'a'.repeat(64),
    },
    createdAt: '2026-12-01T10:00:00.000Z',
    ...overrides,
  };
}

export function aKeptScript(overrides: Partial<KeptScriptView> = {}): KeptScriptView {
  return {
    id: 'script-1',
    floorId: 'floor-1',
    scope: 'floor',
    name: 'db-report',
    file: 'db-report.mjs',
    description: 'Counts the orders per day.',
    usage: 'node {path} data.db',
    source: { kind: 'you' },
    kept: true,
    path: '/home/you/.cubo/floors/floor-1/scripts/db-report.mjs',
    missing: false,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    ...overrides,
  };
}

/** The mark the snapshot carries of an app's state: when it was printed, and its first line. */
export function aStateMark(line: string, at = NOW): AppStateMark {
  return { at, line };
}

export function anApp(overrides: Partial<AppView> = {}): AppView {
  return {
    id: 'app-1',
    floorId: 'floor-1',
    folder: '/apps/notes',
    name: 'release-notes',
    title: 'Release notes',
    description: 'Collects merged work into the next release notes.',
    page: 'page.html',
    lead: 'software-engineer',
    instructions: '',
    commands: [
      { name: 'refresh', title: 'Refresh', run: 'npm run notes', state: true },
      { name: 'publish', title: 'Publish', run: 'npm run publish', state: false },
    ],
    grants: { page: true, lead: true, tools: true, automations: false, commands: ['refresh'] },
    runs: [],
    running: [],
    installedAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

export function anAgentEntry(id: string, text: string): TranscriptEntry {
  return { kind: 'agent', id, text, at: NOW };
}

const ASSIGNED: NoticeBody = {
  kind: 'taskOutcome',
  taskId: 'task-1',
  title: 'Fix the VAT rounding',
  outcome: 'assigned',
  staffId: 'staff-1',
  name: 'Ada',
  agentTypeId: 'software-engineer',
};

export function aNotice(
  body: NoticeBody = ASSIGNED,
  meta: { readonly id?: string; readonly read?: boolean; readonly at?: string } = {},
): Notice {
  return { ...body, id: meta.id ?? 'n-1', at: meta.at ?? NOW, read: meta.read ?? false };
}

export function aUsageReport(overrides: Partial<UsageReportView> = {}): UsageReportView {
  return {
    period: 'week',
    by: 'day',
    from: '2026-12-05',
    to: '2026-12-11',
    total: 0,
    previousTotal: 0,
    input: 0,
    output: 0,
    cachedRead: 0,
    cachedWrite: 0,
    resent: 0,
    compactions: 0,
    freed: 0,
    delivered: { count: 0, tokens: 0 },
    history: [],
    average: 0,
    tasks: [],
    people: [],
    types: [],
    sources: [],
    harnesses: [],
    models: [],
    filters: { harnesses: [], models: [] },
    ...overrides,
  };
}

/** A mock-up of the checkout with two options, the second of two screens, drawn by Ada on task-1. */
export function aMockup(overrides: Partial<DesignView> = {}): DesignView {
  return {
    id: 'design-1',
    floorId: 'floor-1',
    kind: 'mockup',
    title: 'Checkout',
    taskId: 'task-1',
    by: 'Ada',
    options: [
      { id: 'a', label: 'One page', screens: [{ id: 's1', title: 'Cart' }] },
      {
        id: 'b',
        label: 'Steps',
        summary: 'A step per page.',
        screens: [
          { id: 's1', title: 'Cart' },
          { id: 's2', title: 'Pay' },
        ],
      },
    ],
    slides: [],
    version: 1,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

/** A deck of three slides drawn by Ada on task-1, the first pointing to option B of the checkout mock-up. */
export function aDeck(overrides: Partial<DesignView> = {}): DesignView {
  return aMockup({
    id: 'deck-1',
    kind: 'deck',
    title: 'Plan',
    options: [],
    slides: [
      {
        id: 'slide-1',
        title: 'Checkout',
        notes: 'Say why.',
        mockup: { designId: 'design-1', optionId: 'b', screenId: 's2' },
      },
      { id: 'slide-2', title: 'Rollout', mockup: { designId: 'design-1' } },
      { id: 'slide-3', title: 'Risks' },
    ],
    ...overrides,
  });
}
