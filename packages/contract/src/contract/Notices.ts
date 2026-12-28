import { z } from 'zod';

import { ACTION_KINDS } from '../kernel/Autonomy';

/** How many notices the office keeps: the oldest go first. */
export const MAX_NOTICES = 200;

const outcome = z.enum(['assigned', 'hired', 'queued']);

/** What happened, for a toast and the notifications list. People and tasks are named as they were then. */
export const noticeBodySchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('hired'),
    staffId: z.string(),
    name: z.string(),
    agentTypeId: z.string(),
  }),
  z.object({
    kind: z.literal('released'),
    name: z.string(),
    agentTypeId: z.string(),
    /**
     * Set when the office let them go after this long without work; left out when the user fired them.
     * @deprecated People no longer wait to be let go: they leave when their last task closes (a `left` notice). Kept so
     * notices stored by earlier offices still read; removed with the lounge's last fields.
     */
    withoutWorkHours: z.number().optional(),
  }),
  /**
   * People left the floor once nothing held them any more: their last task closed, the lead let them go, or a playbook
   * handed their task on. Those who leave close together are named in one notice, as they were then.
   */
  z.object({
    kind: z.literal('left'),
    names: z.array(z.string()).min(1),
  }),
  z.object({
    kind: z.literal('taskOutcome'),
    taskId: z.string(),
    title: z.string(),
    outcome,
    staffId: z.string().optional(),
    name: z.string().optional(),
    agentTypeId: z.string(),
  }),
  z.object({
    kind: z.literal('needsYou'),
    taskId: z.string(),
    title: z.string(),
    staffId: z.string().optional(),
    question: z.string(),
    /** How many more characters the whole question has than the one here. */
    questionCut: z.number().optional(),
  }),
  z.object({
    kind: z.literal('delegated'),
    taskId: z.string(),
    parentTaskId: z.string(),
    title: z.string(),
    byName: z.string().optional(),
    staffId: z.string().optional(),
    toName: z.string().optional(),
    agentTypeId: z.string(),
  }),
  z.object({
    kind: z.literal('repeating'),
    taskId: z.string(),
    title: z.string(),
    staffId: z.string().optional(),
    everySeconds: z.number(),
    instruction: z.string(),
  }),
  z.object({
    kind: z.literal('told'),
    taskId: z.string(),
    title: z.string(),
    staffId: z.string().optional(),
    /** What went ahead, as the agent named it. */
    action: z.string(),
    /** How many more characters the whole action has than the one here. */
    actionCut: z.number().optional(),
    actionKind: z.enum(ACTION_KINDS),
    /** How many times the person went ahead on the task while this notice was unread, the latest named; 1 when left out. */
    count: z.number().optional(),
  }),
  z.object({
    kind: z.literal('leadAnswered'),
    taskId: z.string(),
    title: z.string(),
    /** Whose questions the floor's lead answered. */
    staffId: z.string().optional(),
    leadName: z.string(),
    count: z.number(),
  }),
  z.object({
    kind: z.literal('health'),
    /** What the office did to look after itself: tasks stopped by its restart were kept, stopped, ready to go on. */
    event: z.enum(['recovered']),
    count: z.number(),
  }),
  /**
   * A source was removed, or its connection was: the automation that started on its events keeps its schedule and loses that
   * trigger.
   */
  z.object({
    kind: z.literal('eventTriggerRemoved'),
    taskId: z.string(),
    title: z.string(),
    staffId: z.string().optional(),
    sourceName: z.string(),
  }),
  /** Ten requests in a row to an event source had a wrong secret: something is trying it, or a sender holds an old one. */
  z.object({
    kind: z.literal('eventSourceRefused'),
    sourceId: z.string(),
    sourceName: z.string(),
    count: z.number(),
  }),
  /** Ten requests in a row to a source that signs had a wrong signature; told at most once an hour. */
  z.object({
    kind: z.literal('eventSourceBadSignature'),
    sourceId: z.string(),
    sourceName: z.string(),
    count: z.number(),
  }),
  /** A source took more than 600 events in ten minutes and paused itself: nothing more is accepted until the user resumes it. */
  z.object({
    kind: z.literal('eventSourcePaused'),
    sourceId: z.string(),
    sourceName: z.string(),
  }),
  /** The office added security rules to its built-in ones, on from now (the user can switch each off in Rules). */
  z.object({
    kind: z.literal('securityRules'),
    count: z.number(),
  }),
  z.object({
    kind: z.literal('taskFailed'),
    taskId: z.string(),
    title: z.string(),
    staffId: z.string().optional(),
    message: z.string(),
  }),
  z.object({
    kind: z.literal('playbook'),
    /** Where a task's playbook got to: a step for you, a gate that did not pass, or the end. */
    event: z.enum(['yourStep', 'blocked', 'done']),
    taskId: z.string(),
    title: z.string(),
    staffId: z.string().optional(),
    playbook: z.string(),
    step: z.string(),
    /** The checks of a blocked step's gate the office would not start, by title. */
    refusedChecks: z.array(z.string()).optional(),
  }),
  /** Accepted work wrote its intended change into the floor's spec: the requirements it changed and those it skipped. */
  z.object({
    kind: z.literal('specApplied'),
    taskId: z.string(),
    title: z.string(),
    floorId: z.string(),
    staffId: z.string().optional(),
    applied: z.array(z.string()),
    skipped: z.array(z.string()),
    /** How many more requirements than those named. */
    more: z.number(),
  }),
  /**
   * The user asked to merge a branch they had already merged by hand: it was delivered as it was, with no new merge
   * commit, `into` naming the branch it is in.
   */
  z.object({
    kind: z.literal('alreadyMerged'),
    taskId: z.string(),
    title: z.string(),
    staffId: z.string().optional(),
    into: z.string(),
  }),
  /**
   * The user dropped a packet whose changes could not be read: its worktree and branch were kept rather than thrown away
   * unseen, for the user to look at, `branch` naming the branch and `folder` the worktree's folder.
   */
  z.object({
    kind: z.literal('workKept'),
    taskId: z.string(),
    title: z.string(),
    staffId: z.string().optional(),
    branch: z.string(),
    folder: z.string(),
  }),
  /**
   * The office took the library files it had written out of a floor's project: how many it removed, and how many it kept
   * because the user changed them (they are the user's now).
   */
  z.object({
    kind: z.literal('libraryCleaned'),
    floorId: z.string(),
    floorName: z.string(),
    removed: z.number(),
    kept: z.number(),
  }),
]);

export type NoticeBody = z.infer<typeof noticeBodySchema>;

export const noticeSchema = z.intersection(
  noticeBodySchema,
  z.object({ id: z.string(), at: z.string(), read: z.boolean() }),
);

export type Notice = z.infer<typeof noticeSchema>;
