import { z } from 'zod';
import { AppInput } from '../kernel/AppInput';
import { MAX_APP_COMMANDS, MAX_APP_INPUT } from '../kernel/Apps';
import { MAX_ATTACHMENT_BYTES, MAX_ATTACHMENTS } from '../kernel/Attachments';
import { ACTION_KINDS, AUTONOMY_LEVELS, AUTONOMY_PRESETS } from '../kernel/Autonomy';
import { CONNECTOR_KINDS, WRITE_POLICIES } from '../kernel/Connectors';
import { DEPARTMENT_COLORS } from '../kernel/DepartmentColor';
import { EXPORT_FORMATS, EXPORT_LANGUAGES, MAX_DESIGN_TEXT } from '../kernel/Designs';
import {
  EVENT_CONDITION_OPS,
  MAX_EVENT_CONDITION_VALUE,
  MAX_EVENT_CONDITIONS,
  MAX_EVENT_FIELDS,
  MAX_EVENT_ROUNDS_PER_HOUR,
  MAX_EVENT_TYPES,
  MIN_EVENT_ROUNDS_PER_HOUR,
} from '../kernel/EventSources';
import {
  LOOP_MINUTES,
  MAX_STARTER_HIRES,
  MAX_STARTER_NOTES,
  MAX_STARTER_REQUIREMENTS,
} from '../kernel/Interview';
import {
  MAX_SCRIPT_DESCRIPTION,
  MAX_SCRIPT_NAME,
  MAX_SCRIPT_USAGE,
  SCRIPT_SCOPES,
} from '../kernel/KeptScripts';
import { PROPOSAL_KINDS } from '../kernel/LibraryProposals';
import { MODEL_TIERS } from '../kernel/Models';
import { ENTRY_TEXT_MAX, NOTEBOOK_KINDS } from '../kernel/Notebook';
import { OFFICE_TOOLS } from '../kernel/OfficeTools';
import { MAX_PREFERENCE, PREFERENCE_KEYS } from '../kernel/Preferences';
import { CONFLICT_PICKS, SHIP_WAYS } from '../kernel/Review';
import { MAX_ATTEMPTS } from '../kernel/Rewind';
import { LIMIT_TARGETS, RULE_KINDS, SENTENCE_OUTCOMES } from '../kernel/Rules';
import { RUN_MODES } from '../kernel/RunMode';
import {
  CAPABILITY_DESCRIPTION_MAX,
  CAPABILITY_NAME_MAX,
  DELTA_PICKS,
  MAX_SCENARIOS,
  REQUIREMENT_STATEMENT_MAX,
  REQUIREMENT_TITLE_MAX,
  SCENARIO_PART_MAX,
} from '../kernel/Spec';
import { TEAMWORK_MODES } from '../kernel/Teamwork';
import { WORKSHOP_KINDS } from '../kernel/Workshops';

const appInput = new AppInput();
const id = z.string().min(1).max(200);
const runMode = z.enum(RUN_MODES);
const color = z.enum(DEPARTMENT_COLORS);
const signIn = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('none') }),
  z.object({ kind: z.literal('bearer') }),
  z.object({ kind: z.literal('header'), header: z.string().max(100) }),
  z.object({ kind: z.literal('env'), variable: z.string().max(100) }),
]);
const connectorKind = z.enum(CONNECTOR_KINDS);
const writes = z.enum(WRITE_POLICIES);
const lookPart = z.number().int().min(0).max(100);
/** The office checks the exact limits; the schema only keeps out what could never fit. */
const attachments = z
  .array(
    z.object({
      name: z.string().max(255),
      mediaType: z.string().max(255),
      data: z.string().max(Math.ceil(MAX_ATTACHMENT_BYTES / 3) * 4 + 4),
    }),
  )
  .max(MAX_ATTACHMENTS)
  .optional();
const compactionLimit = z.object({ enabled: z.boolean(), tokens: z.number().int() });
const look = z.object({
  skin: lookPart,
  hair: lookPart,
  hairStyle: lookPart,
  shirt: lookPart,
  accessory: lookPart,
});

/** A type needs a title or instructions: the office names one given only its instructions. Left out, any harness. */
const agentTypeInput = {
  title: z.string().max(100).optional(),
  description: z.string().max(2000).optional(),
  instructions: z.string().max(20000).optional(),
  harnessId: id.optional(),
  defaultRunMode: runMode,
  model: z.string().max(200).optional(),
  effort: z.string().max(100).optional(),
  tools: z
    .array(z.enum(OFFICE_TOOLS))
    .max(OFFICE_TOOLS.length * 2)
    .optional(),
  skills: z.array(id).max(100).optional(),
  recurrent: z.boolean().optional(),
  mayWrite: z.boolean().optional(),
  mayRun: z.boolean().optional(),
};

const harnessInput = {
  name: z.string().max(100),
  description: z.string().max(2000).optional(),
  command: z.string().max(1000),
  args: z.array(z.string().max(1000)).max(100).optional(),
  env: z.record(z.string(), z.string().max(10000)).optional(),
  modeMap: z.partialRecord(runMode, z.string().max(200)).optional(),
};

const reason = z.string().max(1000);
/** A starter team as the interview proposes it and the user sends it back, edited or not. */
export const STARTER_TEAM = z.object({
  hires: z
    .array(z.object({ agentTypeId: id, department: z.string().trim().min(1).max(40), reason }))
    .max(MAX_STARTER_HIRES),
  autonomy: z.object({ preset: z.enum(AUTONOMY_PRESETS), reason }),
  loop: z
    .object({
      instruction: z.string().trim().min(1).max(2000),
      everyMinutes: z.number().int().min(LOOP_MINUTES.min).max(LOOP_MINUTES.max),
      reason,
    })
    .optional(),
  firstTask: z
    .object({
      title: z.string().max(200),
      prompt: z.string().trim().min(1).max(100000),
      reason,
      playbookId: id.optional(),
    })
    .optional(),
  notes: z
    .array(
      z.object({
        kind: z.enum(NOTEBOOK_KINDS),
        text: z.string().trim().min(1).max(ENTRY_TEXT_MAX),
      }),
    )
    .max(MAX_STARTER_NOTES)
    .optional(),
  spec: z
    .array(
      z.object({
        capability: z.string().trim().min(1).max(CAPABILITY_NAME_MAX),
        title: z.string().trim().min(1).max(REQUIREMENT_TITLE_MAX),
        statement: z.string().trim().min(1).max(REQUIREMENT_STATEMENT_MAX),
        when: z.string().trim().min(1).max(SCENARIO_PART_MAX),
        then: z.string().trim().min(1).max(SCENARIO_PART_MAX),
        on: z.boolean().optional(),
      }),
    )
    .max(MAX_STARTER_REQUIREMENTS)
    .optional(),
});

const staffingTargets = [
  z.object({ kind: z.literal('person'), staffId: id }),
  z.object({ kind: z.literal('agentType'), agentTypeId: id }),
] as const;

/** What a notebook entry says and the files it is about; the office checks the rest. */
const notebookEntry = {
  kind: z.enum(NOTEBOOK_KINDS),
  text: z.string().max(2000),
  paths: z.array(z.string().max(1000)).max(10).optional(),
};

/** A scenario of a requirement; one with an id keeps it, one without gets a new id. */
const specScenario = z.object({
  id: id.optional(),
  when: z.string().max(SCENARIO_PART_MAX),
  then: z.string().max(SCENARIO_PART_MAX),
});

const specScenarios = z.array(specScenario).max(MAX_SCENARIOS);

/** What an automation does, how often, what starts its round and when it may run; the office checks the rest. */
const appGrants = z.object({
  page: z.boolean(),
  lead: z.boolean(),
  tools: z.boolean(),
  automations: z.boolean(),
  commands: z.array(z.string().max(80)).max(MAX_APP_COMMANDS).readonly(),
});

/** The events that also start an automation's rounds: the source and the types; the fields the user lets through. */
const eventTrigger = z.object({
  sourceId: id,
  types: z.array(z.string().max(200)).max(MAX_EVENT_TYPES).readonly(),
  conditions: z
    .array(
      z.object({
        field: z.string().max(200),
        op: z.enum(EVENT_CONDITION_OPS),
        value: z.string().max(MAX_EVENT_CONDITION_VALUE),
      }),
    )
    .max(MAX_EVENT_CONDITIONS)
    .readonly()
    .optional(),
  fields: z.array(z.string().max(200)).max(MAX_EVENT_FIELDS).readonly().optional(),
  roundsPerHour: z
    .number()
    .int()
    .min(MIN_EVENT_ROUNDS_PER_HOUR)
    .max(MAX_EVENT_ROUNDS_PER_HOUR)
    .optional(),
});

const automation = {
  instruction: z.string().max(4000),
  everySeconds: z.number().int(),
  check: z.string().max(4000).optional(),
  trigger: z
    .discriminatedUnion('kind', [
      z.object({ kind: z.literal('schedule') }),
      z.object({ kind: z.literal('files'), paths: z.array(z.string().max(1000)).max(20) }),
      z.object({ kind: z.literal('failingCheck'), ruleId: id }),
      z.object({ kind: z.literal('app'), appId: id, command: z.string().max(80) }),
    ])
    .optional(),
  hours: z
    .object({
      days: z.array(z.number().int().min(0).max(6)).max(7),
      from: z.number().int().min(0).max(1440),
      to: z.number().int().min(0).max(1440),
    })
    .optional(),
  onEvent: eventTrigger.optional(),
};

export const COMMANDS = {
  'floors.open': z.object({ path: z.string().max(4000), name: z.string().max(100).optional() }),
  'floors.rename': z.object({ floorId: id, name: z.string().max(100) }),
  'floors.move': z.object({ floorId: id, to: z.number().int().min(0).max(1000) }),
  'floors.setStaffing': z.object({
    floorId: id,
    autoHire: z.boolean().nullable().optional(),
    /** @deprecated Accepted and ignored: people leave when their last task closes. Removed in a later release. */
    release: z.boolean().optional(),
    /** @deprecated Accepted and ignored: people leave when their last task closes. Removed in a later release. */
    releaseAfterHours: z.number().int().optional(),
  }),
  'floors.setLibraryInProject': z.object({ floorId: id, on: z.boolean() }),
  'floors.close': z.object({ floorId: id, deleteFolder: z.boolean().optional() }),
  'floors.hireLead': z.object({ floorId: id }),
  'floors.interview': z.object({ floorId: id }),
  'floors.proposeTeam': z.object({
    floorId: id,
    found: z.string().max(4000),
    answers: z
      .array(z.object({ question: z.string().max(1000), answer: z.string().max(2000) }))
      .max(3),
  }),
  'floors.setUp': z.object({
    floorId: id,
    team: STARTER_TEAM,
    found: z.string().max(4000).optional(),
  }),
  'floors.skipInterview': z.object({ floorId: id, found: z.string().max(4000).optional() }),
  'departments.add': z.object({
    floorId: id,
    name: z.string().max(100),
    color: color.optional(),
    defaultAgentTypeId: id.optional(),
  }),
  'departments.update': z.object({
    floorId: id,
    departmentId: id,
    name: z.string().max(100).optional(),
    color: color.optional(),
    defaultAgentTypeId: id.nullable().optional(),
  }),
  'departments.remove': z.object({ floorId: id, departmentId: id, moveTo: id.optional() }),
  'staff.hire': z.object({
    floorId: id,
    departmentId: id,
    agentTypeId: id,
    name: z.string().max(100).optional(),
    modelId: id.optional(),
    effort: id.optional(),
  }),
  'staff.update': z.object({
    staffId: id,
    name: z.string().max(100).optional(),
    look: look.optional(),
    agentTypeId: id.optional(),
    departmentId: id.optional(),
    modelId: id.nullable().optional(),
    effort: id.nullable().optional(),
    notes: z.string().max(10000).optional(),
  }),
  'staff.fire': z.object({ staffId: id }),
  /** @deprecated There is no lounge: accepted, fires nobody and keeps everyone named. Removed in a later release. */
  'staff.fireLounge': z.object({ floorId: id, staffIds: z.array(id).min(1).max(500) }),
  'agentTypes.create': z.object({ ...agentTypeInput, floorId: id.optional() }),
  'agentTypes.update': z.object({ agentTypeId: id, ...agentTypeInput }),
  'agentTypes.remove': z.object({ agentTypeId: id, floorId: id.optional() }),
  'agentTypes.copy': z.object({ agentTypeId: id, floorId: id }),
  'agentTypes.saveManifest': z.object({
    text: z.string().max(40000),
    agentTypeId: id.optional(),
    floorId: id.optional(),
  }),
  'agentTypes.setModel': z.object({ agentTypeId: id, model: z.string().max(200) }),
  'skills.add': z.object({ text: z.string().max(100000), floorId: id.optional() }),
  'skills.update': z.object({ skillId: id, text: z.string().max(100000) }),
  'skills.remove': z.object({ skillId: id, floorId: id.optional() }),
  'skills.copy': z.object({ skillId: id, floorId: id }),
  'skills.text': z.object({ skillId: id }),
  'skills.file': z.object({ skillId: id, path: z.string().max(500) }),
  'playbooks.add': z.object({ text: z.string().max(50000) }),
  'playbooks.update': z.object({ playbookId: id, text: z.string().max(50000) }),
  'playbooks.remove': z.object({ playbookId: id }),
  'notebook.add': z.object({ floorId: id, ...notebookEntry }),
  'notebook.update': z.object({ entryId: id, ...notebookEntry }),
  'notebook.keep': z.object({ entryId: id }),
  'notebook.drop': z.object({ entryId: id }),
  'notebook.export': z.object({ floorId: id }),
  'spec.addCapability': z.object({
    floorId: id,
    name: z.string().max(CAPABILITY_NAME_MAX),
    description: z.string().max(CAPABILITY_DESCRIPTION_MAX),
  }),
  'spec.updateCapability': z.object({
    capabilityId: id,
    name: z.string().max(CAPABILITY_NAME_MAX).optional(),
    description: z.string().max(CAPABILITY_DESCRIPTION_MAX).optional(),
  }),
  'spec.removeCapability': z.object({ capabilityId: id }),
  'spec.keep': z.object({ capabilityId: id }),
  'spec.addRequirement': z.object({
    capabilityId: id,
    title: z.string().max(REQUIREMENT_TITLE_MAX),
    statement: z.string().max(REQUIREMENT_STATEMENT_MAX),
    scenarios: specScenarios,
  }),
  'spec.updateRequirement': z.object({
    capabilityId: id,
    requirementId: id,
    title: z.string().max(REQUIREMENT_TITLE_MAX).optional(),
    statement: z.string().max(REQUIREMENT_STATEMENT_MAX).optional(),
    scenarios: specScenarios.optional(),
  }),
  'spec.removeRequirement': z.object({ capabilityId: id, requirementId: id }),
  'libraryProposals.keep': z.object({ kind: z.enum(PROPOSAL_KINDS), id }),
  'libraryProposals.drop': z.object({ kind: z.enum(PROPOSAL_KINDS), id }),
  'scripts.keep': z.object({ scriptId: id }),
  'scripts.update': z.object({
    scriptId: id,
    name: z.string().max(MAX_SCRIPT_NAME),
    description: z.string().max(MAX_SCRIPT_DESCRIPTION),
    usage: z.string().max(MAX_SCRIPT_USAGE),
  }),
  'scripts.drop': z.object({ scriptId: id }),
  'scripts.remove': z.object({ scriptId: id }),
  'scripts.setScope': z.object({ scriptId: id, scope: z.enum(SCRIPT_SCOPES) }),
  /** Looks for the tools of the catalogue on this computer again; it runs their version probes. */
  'tools.check': z.object({}),
  /** Approves the install a proposal shows: the digest is the plan's, so a plan that changed since the card was drawn is refused. */
  'toolProposals.approve': z.object({
    proposalId: id,
    digest: z.string().regex(/^[0-9a-f]{64}$/),
    approvedAt: z.string().max(40).optional(),
  }),
  /** Keeps the tool from this task only. */
  'toolProposals.skip': z.object({ proposalId: id }),
  /** Declines the tool on its floor until the user allows proposals of it again. */
  'toolProposals.decline': z.object({ proposalId: id }),
  /** Allows proposals of a tool declined on a floor again. */
  'tools.allowAgain': z.object({ floorId: id, tool: z.string().min(1).max(100) }),
  /**
   * Starts a task whose person makes the app the user describes on the floor; a global one in the user's apps folder,
   * on every floor.
   */
  'apps.create': z.object({
    floorId: id,
    request: z.string().max(4000).min(1),
    global: z.boolean().optional(),
  }),
  /** Starts a task on the app's floor whose person changes the app's folder as the user asks and installs it again. */
  'apps.change': z.object({ appId: id, request: z.string().max(4000).min(1) }),
  'apps.inspect': z.object({ folder: z.string().max(4000).min(1) }),
  'apps.install': z.object({
    floorId: id,
    folder: z.string().max(4000).min(1),
    grants: appGrants,
    global: z.boolean().optional(),
  }),
  'apps.reinstall': z.object({ appId: id }),
  'apps.grant': z.object({ appId: id, grants: appGrants }),
  'apps.remove': z.object({ appId: id }),
  /** On every floor, or only on the floor it was made on. */
  'apps.setGlobal': z.object({ appId: id, global: z.boolean() }),
  'apps.copy': z.object({ appId: id, floorId: id }),
  /** Hangs the app on the floor's wall as a screen, or takes it down. */
  'apps.setOnWall': z.object({ appId: id, floorId: id, onWall: z.boolean() }),
  /** On the floor it is used on: a global app runs on any floor; left out, its own floor. */
  'apps.run': z.object({
    appId: id,
    command: z.string().max(80),
    floorId: id.optional(),
    /** What the page gives the command, as the env var CUBO_INPUT; never part of the command text. */
    input: z
      .string()
      .max(MAX_APP_INPUT, `A command’s input has at most ${MAX_APP_INPUT} characters.`)
      .refine(
        (input) => appInput.problem(input) === undefined,
        'A command’s input has no control characters.',
      )
      .optional(),
    /** `PERSON_RUN_MARK` when the person started it with a click; anything else, or nothing, is not the person's. */
    mark: z.string().max(40).optional(),
  }),
  'apps.ask': z.object({ appId: id, request: z.string().max(4000), floorId: id.optional() }),
  'apps.page': z.object({ appId: id }),
  'apps.state': z.object({ appId: id, floorId: id }),
  /** Every page of a mock-up or deck, which the snapshot leaves out. */
  'designs.pages': z.object({ designId: id }),
  'designs.vote': z.object({
    designId: id,
    optionId: id,
    note: z.string().max(MAX_DESIGN_TEXT).optional(),
  }),
  'designs.feedback': z.object({
    designId: id,
    text: z.string().max(MAX_DESIGN_TEXT),
    optionId: id.optional(),
    screenId: id.optional(),
    slideId: id.optional(),
  }),
  'designs.remove': z.object({ designId: id }),
  'designs.export': z.object({
    designId: id,
    format: z.enum(EXPORT_FORMATS),
    language: z.enum(EXPORT_LANGUAGES).optional(),
  }),
  'visitors.look': z.object({ floorId: id, again: z.boolean().optional() }),
  'speech.prepare': z.object({}),
  // Two minutes of 16 kHz mono 16-bit WAV, in base64; the office checks the exact length.
  'speech.transcribe': z.object({
    audio: z.string().max(5_200_000),
    language: z.enum(['en', 'pt']).optional(),
  }),
  'visitors.moveIn': z.object({ floorId: id, sessionId: z.string().max(500), agentTypeId: id }),
  'skills.folder': z.object({ floorId: id }),
  'agentTypes.folder': z.object({ floorId: id }),
  'skillSources.add': z.object({
    kind: z.enum(['registry', 'git']),
    url: z.string().max(2000),
    name: z.string().max(200).optional(),
    ref: z.string().max(400).optional(),
    syncAtStart: z.boolean().optional(),
    floorId: id.optional(),
  }),
  'skillSources.update': z.object({
    sourceId: id,
    name: z.string().max(200).nullable().optional(),
    ref: z.string().max(400).nullable().optional(),
    syncAtStart: z.boolean().optional(),
    floors: z.array(id).max(200).nullable().optional(),
  }),
  'skillSources.sync': z.object({ sourceId: id.optional() }),
  'skillSources.remove': z.object({ sourceId: id }),
  'skillSources.browse': z.object({ sourceId: id }),
  'skillSources.install': z.object({ sourceId: id, ref: z.string().max(4000) }),
  'skills.suggest': z.object({
    title: z.string().max(200),
    description: z.string().max(2000).optional(),
    instructions: z.string().max(100000).optional(),
  }),
  'harnesses.create': z.object(harnessInput),
  'harnesses.update': z.object({ harnessId: id, ...harnessInput }),
  'harnesses.setEnvironment': z.object({
    harnessId: id,
    env: z.record(z.string(), z.string().max(10000)),
  }),
  'harnesses.setTierMap': z.object({
    harnessId: id,
    tierMap: z.partialRecord(z.enum(MODEL_TIERS), z.string().max(1000)),
  }),
  'harnesses.setCompaction': z.object({
    harnessId: id,
    compaction: z.discriminatedUnion('mode', [
      z.object({ mode: z.literal('auto') }),
      z.object({ mode: z.literal('command'), command: z.string().max(200) }),
      z.object({ mode: z.literal('off') }),
    ]),
  }),
  'harnesses.remove': z.object({ harnessId: id }),
  'harnesses.probe': z.object({ harnessId: id }),
  'harnesses.authenticate': z.object({ harnessId: id, methodId: id }),
  'harnesses.signIns': z.object({}),
  /** One harness, or every harness that is signed in when none is given. */
  'harnesses.signOut': z.object({ harnessId: id.optional() }),
  /** Keeps one of the person's preferences; `null` forgets it. */
  'preferences.set': z.object({
    key: z.enum(PREFERENCE_KEYS),
    value: z.string().max(MAX_PREFERENCE).nullable(),
  }),
  'settings.update': z.object({
    maxWorking: z.number().int().optional(),
    autoHire: z.boolean().optional(),
    defaultRunMode: runMode.optional(),
    officeHarnessId: id.optional(),
    teamwork: z.enum(TEAMWORK_MODES).optional(),
    finishOnItsOwn: z.boolean().optional(),
    compaction: z.object({ betweenTurns: compactionLimit, midTurn: compactionLimit }).optional(),
  }),
  'tasks.create': z.object({
    floorId: id,
    prompt: z.string().max(100000),
    target: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('auto') }),
      ...staffingTargets,
      z.object({ kind: z.literal('skills'), skillIds: z.array(id).min(1).max(10) }),
    ]),
    runMode: runMode.optional(),
    hireName: z.string().max(100).optional(),
    startId: id.optional(),
    attachments,
    /** The playbook it follows, or "auto" for the office to choose one. */
    playbookId: id.optional(),
    /** How many attempts race at the same work, each in its own worktree or copy. */
    attempts: z.number().int().min(1).max(MAX_ATTEMPTS).optional(),
    /** Whether the office accepts the work once it is done; left out, the office's setting. */
    finishOnItsOwn: z.boolean().optional(),
  }),
  'tasks.check': z.object({
    floorId: id,
    target: z.discriminatedUnion('kind', staffingTargets),
    hireName: z.string().max(100).optional(),
  }),
  'tasks.cancelStart': z.object({ startId: id }),
  'tasks.send': z.object({ taskId: id, text: z.string().max(100000), attachments }),
  'tasks.unqueue': z.object({
    taskId: id,
    index: z.number().int().min(0),
    text: z.string().max(100000),
  }),
  /** `cardId` is the card being answered: an answer settles that card and no other. */
  'tasks.answer': z.object({
    taskId: id,
    cardId: id,
    optionId: id,
    note: z.string().max(4000).optional(),
  }),
  'tasks.stop': z.object({ taskId: id }),
  'tasks.repeatPause': z.object({ taskId: id, paused: z.boolean() }),
  'tasks.repeatStop': z.object({ taskId: id }),
  'tasks.repeatRunNow': z.object({ taskId: id }),
  'automations.create': z.object({
    floorId: id,
    target: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('auto') }),
      ...staffingTargets,
    ]),
    runMode: runMode.optional(),
    ...automation,
  }),
  'automations.update': z.object({ taskId: id, ...automation }),
  'tasks.interrupt': z.object({ taskId: id }),
  'tasks.steer': z.object({ taskId: id, text: z.string().max(100000), attachments }),
  'tasks.startFresh': z.object({ taskId: id }),
  'tasks.restart': z.object({ taskId: id }),
  'tasks.prioritise': z.object({ taskId: id }),
  'tasks.close': z.object({ taskId: id }),
  'tasks.ship': z.object({
    taskId: id,
    way: z.enum(SHIP_WAYS),
    picks: z.record(z.string().max(4096), z.enum(CONFLICT_PICKS)).optional(),
    /** What you picked for each out-of-date delta of the task's intended change, by delta id. */
    specPicks: z.record(id, z.enum(DELTA_PICKS)).optional(),
    /** Commit the files nobody committed in the task's worktree first, as the user asked. */
    commit: z.literal(true).optional(),
  }),
  'tasks.keep': z.object({
    taskId: id,
    /** Commit the files nobody committed in the task's worktree first, as the user asked. */
    commit: z.literal(true).optional(),
  }),
  'tasks.playbookMoveOn': z.object({ taskId: id }),
  'tasks.playbookSendBack': z.object({ taskId: id }),
  'tasks.drop': z.object({ taskId: id }),
  'tasks.keepAttempt': z.object({ taskId: id }),
  'tasks.rewindPreview': z.object({ taskId: id, entryId: id }),
  'tasks.rewind': z.object({ taskId: id, entryId: id }),
  'reviews.follow': z.object({}),
  'tasks.setRunMode': z.object({ taskId: id, runMode }),
  'tasks.setFinishOnItsOwn': z.object({ taskId: id, on: z.boolean() }),
  'tasks.setModel': z.object({ taskId: id, modelId: id }),
  'tasks.setEffort': z.object({ taskId: id, effortId: id }),
  'files.open': z.object({ floorId: id, workspaceId: id, path: z.string().max(4000) }),
  'files.create': z.object({
    floorId: id,
    workspaceId: id,
    path: z.string().max(4000),
    kind: z.enum(['file', 'folder']),
  }),
  'files.write': z.object({
    floorId: id,
    workspaceId: id,
    path: z.string().max(4000),
    text: z.string().max(524288),
  }),
  'files.rename': z.object({
    floorId: id,
    workspaceId: id,
    path: z.string().max(4000),
    to: z.string().max(4000),
  }),
  'files.remove': z.object({ floorId: id, workspaceId: id, path: z.string().max(4000) }),
  'files.commit': z.object({
    floorId: id,
    workspaceId: id,
    paths: z.array(z.string().max(4000)).min(1).max(5000),
    message: z.string().trim().min(1).max(10000),
  }),
  'terminals.open': z.object({
    floorId: id,
    cols: z.number().int().min(1).max(1000).optional(),
    rows: z.number().int().min(1).max(1000).optional(),
  }),
  'terminals.write': z.object({ tabId: id, data: z.string().max(100000) }),
  'terminals.resize': z.object({
    tabId: id,
    cols: z.number().int().min(1).max(1000),
    rows: z.number().int().min(1).max(1000),
  }),
  'terminals.close': z.object({ tabId: id }),
  'browser.open': z.object({ floorId: id, url: z.string().max(4000).optional() }),
  'browser.navigate': z.object({ tabId: id, url: z.string().max(4000) }),
  'browser.back': z.object({ tabId: id }),
  'browser.forward': z.object({ tabId: id }),
  'browser.reload': z.object({ tabId: id }),
  'browser.close': z.object({ tabId: id }),
  'rules.add': z.object({
    kind: z.enum(RULE_KINDS),
    title: z.string().max(80),
    text: z.string().max(4000),
    limitOn: z.enum(LIMIT_TARGETS).optional(),
    outcome: z.enum(SENTENCE_OUTCOMES).optional(),
    floorId: id.optional(),
    agentTypeId: id.optional(),
    /** Sent by the Rules page alone: you typed this allow rule, so it covers any request with its title. */
    byTitle: z.literal(true).optional(),
  }),
  'rules.update': z.object({
    ruleId: id,
    title: z.string().max(80).optional(),
    text: z.string().max(4000).optional(),
    limitOn: z.enum(LIMIT_TARGETS).optional(),
    outcome: z.enum(SENTENCE_OUTCOMES).optional(),
    floorId: id.nullable().optional(),
    agentTypeId: id.nullable().optional(),
    off: z.boolean().optional(),
  }),
  /** "Always" on a card: the office makes the floor's allow rule from the request it holds under `cardId`. */
  'rules.allowCard': z.object({ taskId: id, cardId: id, title: z.string().max(80) }),
  'rules.accept': z.object({ ruleId: id }),
  'rules.remove': z.object({ ruleId: id }),
  'eventSources.create': z.object({
    connectorId: id,
    name: z.string().max(60),
    signing: z.boolean().optional(),
  }),
  'eventSources.setSigning': z.object({ sourceId: id, signing: z.boolean() }),
  'eventSources.newSecret': z.object({ sourceId: id }),
  'eventSources.remove': z.object({ sourceId: id }),
  'eventSources.resume': z.object({ sourceId: id }),
  'eventSources.test': z.object({ sourceId: id }),
  'eventSources.history': z.object({ sourceId: id }),
  'connectors.add': z.object({
    name: z.string().max(60),
    kind: connectorKind,
    address: z.string().max(2000),
    signIn,
    writes,
    agentTypeIds: z.array(id).max(100).optional(),
    secret: z.string().max(10_000).optional(),
  }),
  'connectors.update': z.object({
    connectorId: id,
    name: z.string().max(60).optional(),
    kind: connectorKind.optional(),
    address: z.string().max(2000).optional(),
    signIn: signIn.optional(),
    writes: writes.optional(),
    /** Null opens it to every agent type. */
    agentTypeIds: z.array(id).max(100).nullable().optional(),
  }),
  'connectors.signIn': z.object({ connectorId: id, secret: z.string().max(10_000).nullable() }),
  'connectors.refresh': z.object({ connectorId: id }),
  'connectors.remove': z.object({ connectorId: id }),
  'floors.setAutonomy': z.object({
    floorId: id,
    preset: z.enum([...AUTONOMY_PRESETS, 'custom']),
    levels: z.record(z.enum(ACTION_KINDS), z.enum(AUTONOMY_LEVELS)).optional(),
    planFirst: z.boolean(),
  }),
  'floors.setTypeDial': z.object({
    floorId: id,
    agentTypeId: id,
    preset: z.enum(AUTONOMY_PRESETS).nullable(),
  }),
  'chats.start': z.object({ floorId: id, text: z.string().max(20_000), staffId: id.optional() }),
  'chats.send': z.object({ chatId: id, text: z.string().max(20_000) }),
  'chats.stop': z.object({ chatId: id }),
  'chats.delete': z.object({ chatId: id }),
  'workshops.start': z.object({
    kind: z.enum(WORKSHOP_KINDS),
    text: z.string().max(20_000),
    floorId: id.optional(),
    targetId: id.optional(),
    /** The settings the user chose in the form; the agent is told them, the transcript does not show them. */
    preferences: z
      .object({
        defaultRunMode: runMode.optional(),
        model: agentTypeInput.model,
        effort: agentTypeInput.effort,
        tools: agentTypeInput.tools,
        skills: agentTypeInput.skills,
        recurrent: agentTypeInput.recurrent,
        mayWrite: agentTypeInput.mayWrite,
        mayRun: agentTypeInput.mayRun,
      })
      .strict()
      .optional(),
  }),
  'workshops.send': z.object({ workshopId: id, text: z.string().max(20_000) }),
  'workshops.stop': z.object({ workshopId: id }),
  'workshops.answer': z.object({ workshopId: id, cardId: id, optionId: id }),
  /**
   * Saves a workshop's draft. `secrets` are the values the user typed for its secret fields (a connection's sign-in, a
   * harness's environment), by field name: they go to the office's secret store, never to the workshop.
   */
  'workshops.save': z.object({
    workshopId: id,
    secrets: z.record(z.string().max(200), z.string().max(10_000)).optional(),
  }),
  'workshops.close': z.object({ workshopId: id }),
  'notices.markRead': z.object({ ids: z.array(id).max(200) }),
  'notices.markAllRead': z.object({}),
  'notices.clearRead': z.object({}),
} as const;

export type CommandName = keyof typeof COMMANDS;

export type CommandInput<N extends CommandName> = z.input<(typeof COMMANDS)[N]>;

export type ParsedCommand<N extends CommandName> = z.output<(typeof COMMANDS)[N]>;

export type FailureView = {
  readonly name: string;
  readonly message?: string;
  readonly [key: string]: unknown;
};

export type CommandResult =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly failure: FailureView };
