import type { ReviewView, TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import type { ShipWay } from '@cubo/contract/kernel/Review';
import type { Result } from '@jsfsi-core/ts-crossplatform';
import { useInjection } from '@jsfsi-core/ts-react';
import {
  Archive,
  CheckCircle2,
  Copy,
  ExternalLink,
  GitBranch,
  GitMerge,
  GitPullRequest,
  Trash2,
  Undo2,
  XCircle,
} from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import type { OfficeFailure } from '../../../domain/models/OfficeFailure';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { type LineComment, Review } from '../../../domain/models/Review';
import { TokenUsage } from '../../../domain/models/TokenUsage';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useSnapshot } from '../../app/OfficeHooks';
import { useCloseTask } from '../../app/useCloseTask';
import { CacheRate } from '../../components/drawer/TaskRoomParts';
import { TaskToolProposals } from '../../components/drawer/TaskToolProposals';
import { Markdown } from '../../components/Markdown';
import { NoChecksNote } from '../../components/NoChecksNote';
import { Avatar } from '../../components/people/Avatar';
import { Button } from '../../components/primitives/button';
import { Textarea } from '../../components/primitives/textarea';
import { KeptScriptCard } from '../rules/KeptScriptCard';
import { NotebookEntryCard } from '../rules/NotebookTab';
import { useRefusalText } from '../rules/refusalText';
import { allPicked, CopyConflicts, type Picks } from './CopyConflicts';
import { PacketChanges } from './PacketChanges';
import { allSpecPicked, PacketSpec, type SpecPicks } from './PacketSpec';
import { ProposedAgentTypeCard } from './ProposedAgentTypeCard';
import { ProposedSkillCard } from './ProposedSkillCard';
import { RaceCompare } from './RaceCompare';

/**
 * The checks the office ran on the work, each with the end of what it printed; none says why the work waits, with the
 * link to add checks, as New task does.
 */
function Checks({
  checks,
  floorId,
}: {
  checks: NonNullable<TaskView['review']>['checks'];
  floorId: string;
}) {
  const { t } = useTranslation();
  const refusalText = useRefusalText();
  if (checks.length === 0) return <NoChecksNote floorId={floorId} force />;
  return (
    <ul aria-label={t('review.checks')} className="flex flex-col gap-1.5">
      {checks.map((check) => (
        <li key={check.command}>
          <details className="rounded-md border px-3 py-2 text-sm">
            <summary className="flex cursor-pointer items-center gap-2">
              {check.passed ? (
                <CheckCircle2 className="size-4 text-success" aria-label={t('review.passed')} />
              ) : (
                <XCircle className="size-4 text-destructive" aria-label={t('review.failedCheck')} />
              )}
              <span className="font-medium">{check.title}</span>
              <code className="truncate text-xs text-muted-foreground">{check.command}</code>
            </summary>
            <pre className="mt-2 max-h-48 overflow-auto rounded bg-muted p-2 font-mono text-xs whitespace-pre-wrap">
              {check.refused ? refusalText(check.refused) : check.output || t('review.noOutput')}
            </pre>
          </details>
        </li>
      ))}
    </ul>
  );
}

/**
 * The files nobody committed in the task's worktree: a merge takes commits only, so shipping commits them first, and only
 * once the user clicks to.
 */
function Uncommitted({ uncommitted }: { uncommitted: NonNullable<ReviewView['uncommitted']> }) {
  const { t } = useTranslation();
  const heading = t('review.uncommitted', { count: uncommitted.count });
  const more = uncommitted.count - uncommitted.paths.length;
  return (
    <div className="flex flex-col gap-1 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-xs">
      <p className="font-medium">{heading}</p>
      <ul aria-label={heading} className="flex flex-col gap-0.5 font-mono">
        {uncommitted.paths.map((path) => (
          <li key={path} className="truncate">
            {path}
          </li>
        ))}
        {more > 0 && <li className="font-sans">{t('review.uncommittedMore', { count: more })}</li>}
      </ul>
    </div>
  );
}

/**
 * A review packet: the lead's summary first, the checks the office ran, and the changes with comments on any line. The
 * comments go back to the lead as one message; or the work ships, stays as a branch, or goes.
 */
export function ReviewPacket({ task }: { task: TaskView }) {
  const selectors = useInjection(OfficeSelectors);
  const reviews = useInjection(Review);
  const tokenUsage = useInjection(TokenUsage);
  const { t, i18n } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const snapshot = useSnapshot();
  const [comments, setComments] = useState<Readonly<Record<string, LineComment>>>({});
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [picks, setPicks] = useState<Picks>({});
  const [specPicks, setSpecPicks] = useState<SpecPicks>({});
  const closing = useCloseTask();
  const review = task.review!;
  const lead = selectors.personById(snapshot, task.staffId);
  const name = lead?.name ?? t('toast.someone');
  const base = selectors.floorById(snapshot, task.floorId)?.git?.baseBranch;
  const count = Object.keys(comments).length;
  const change = selectors.specChangeOf(snapshot, task.id);
  const specPicked = allSpecPicked(change, specPicks);
  // The office read that the work changed no file and no spec: there is nothing to merge, accept or keep, only to read.
  const answer = review.answer === true;
  // Files nobody committed go with the branch only once the user clicks to commit them first.
  const uncommitted = review.uncommitted;
  const commit = uncommitted ? { commit: true as const } : {};
  // A merge that conflicted: the branch stays, to keep or to send back to its person to resolve.
  const conflict = review.mergeConflict;
  const worktree = task.worktree;
  const proposals = snapshot.notebook.filter(
    (entry) => !entry.kept && entry.source.kind === 'task' && entry.source.taskId === task.id,
  );
  const scripts = snapshot.scripts.filter(
    (script) => !script.kept && script.source.kind === 'task' && script.source.taskId === task.id,
  );
  const agentTypeProposals = snapshot.agentTypeProposals.filter(
    ({ proposal }) => proposal.taskId === task.id,
  );
  const skillProposals = snapshot.skillProposals.filter(
    ({ proposal }) => proposal.taskId === task.id,
  );

  const act = async (action: () => Promise<unknown>) => {
    setBusy(true);
    await action();
    setBusy(false);
  };
  // A refused ship or keep may come from a worktree that changed since Review read it (it can be read now, or has files
  // nobody committed): the changes are read again, which also renews the packet's note.
  const [filesRead, setFilesRead] = useState(0);
  const shipping = (action: () => Promise<Result<unknown, OfficeFailure>>) =>
    act(async () => {
      const [, failure] = await action();
      if (failure) setFilesRead((now) => now + 1);
    });
  const ship = (way: ShipWay) => {
    const outdatedPicks = reviews.outdatedPicks(change, specPicks);
    return shipping(() =>
      run('tasks.ship', {
        taskId: task.id,
        way,
        ...commit,
        ...(Object.keys(picks).length > 0 ? { picks } : {}),
        ...(Object.keys(outdatedPicks).length > 0 ? { specPicks: outdatedPicks } : {}),
      }),
    );
  };
  const sendBack = (branch: string, { into, files }: NonNullable<ReviewView['mergeConflict']>) =>
    act(() =>
      run('tasks.send', {
        taskId: task.id,
        text: reviews.resolveConflictMessage(branch, into, files),
      }),
    );
  const send = () =>
    act(async () => {
      const [, failure] = await run('tasks.send', {
        taskId: task.id,
        text: reviews.commentsMessage(Object.values(comments), note),
      });
      if (failure) return;
      setComments({});
      setNote('');
    });

  return (
    <article aria-label={t('review.packet', { title: task.title })} className="flex flex-col gap-5">
      <header className="flex flex-wrap items-center gap-3">
        {lead && <Avatar look={lead.look} name={lead.name} size={40} />}
        <div className="min-w-48 flex-1">
          <h2 className="text-lg font-semibold text-pretty">{task.title}</h2>
          <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
            {t('review.by', { name })}
            {task.worktree && (
              <span className="inline-flex items-center gap-1 font-mono text-xs">
                <GitBranch className="size-3.5" />
                {task.worktree.branch}
              </span>
            )}
            {task.copy && (
              <span className="inline-flex items-center gap-1 text-xs" title={task.copy.path}>
                <Copy className="size-3.5" />
                {t('review.copy')}
              </span>
            )}
            {task.tokens !== undefined && (
              <span className="tabular-nums">
                {t('room.tokens', { tokens: tokenUsage.formatTokens(task.tokens, i18n.language) })}
              </span>
            )}
            <CacheRate cache={task.cache} />
          </p>
        </div>
        <Button size="sm" variant="outline" asChild>
          <Link to={`/floors/${task.floorId}/tasks/${task.id}`}>
            <ExternalLink />
            {t('review.openRoom')}
          </Link>
        </Button>
      </header>

      {task.race && <RaceCompare task={task} />}

      <section aria-labelledby="packet-summary" className="flex flex-col gap-2">
        <h3 id="packet-summary" className="text-sm font-semibold">
          {t('review.summary', { name })}
        </h3>
        {review.summary ? (
          <div className="rounded-lg border bg-card p-4">
            <Markdown text={review.summary} />
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">{t('review.noSummary')}</p>
        )}
      </section>

      <section aria-labelledby="packet-checks" className="flex flex-col gap-2">
        <h3 id="packet-checks" className="text-sm font-semibold">
          {t('review.checks')}
        </h3>
        <Checks checks={review.checks} floorId={task.floorId} />
      </section>

      {change && change.deltas.length > 0 && (
        <PacketSpec
          change={change}
          picks={specPicks}
          onPick={(deltaId, pick) => setSpecPicks((now) => ({ ...now, [deltaId]: pick }))}
        />
      )}

      {proposals.length > 0 && (
        <section aria-labelledby="packet-notebook" className="flex flex-col gap-2">
          <h3 id="packet-notebook" className="text-sm font-semibold">
            {t('review.notebook', { name })}
          </h3>
          <ul className="flex flex-col gap-2">
            {proposals.map((entry) => (
              <NotebookEntryCard key={entry.id} entry={entry} />
            ))}
          </ul>
        </section>
      )}

      {scripts.length > 0 && (
        <section aria-labelledby="packet-scripts" className="flex flex-col gap-2">
          <h3 id="packet-scripts" className="text-sm font-semibold">
            {t('review.scripts', { name })}
          </h3>
          <ul className="flex flex-col gap-2">
            {scripts.map((script) => (
              <KeptScriptCard key={script.id} script={script} />
            ))}
          </ul>
        </section>
      )}

      <TaskToolProposals task={task} />

      {agentTypeProposals.length > 0 && (
        <section aria-labelledby="packet-agent-types" className="flex flex-col gap-2">
          <h3 id="packet-agent-types" className="text-sm font-semibold">
            {t('review.agentTypes', { name })}
          </h3>
          <ul className="flex flex-col gap-2">
            {agentTypeProposals.map((agentType) => (
              <ProposedAgentTypeCard key={agentType.id} agentType={agentType} />
            ))}
          </ul>
        </section>
      )}

      {skillProposals.length > 0 && (
        <section aria-labelledby="packet-skills" className="flex flex-col gap-2">
          <h3 id="packet-skills" className="text-sm font-semibold">
            {t('review.skills', { name })}
          </h3>
          <ul className="flex flex-col gap-2">
            {skillProposals.map((skill) => (
              <ProposedSkillCard key={skill.id} skill={skill} />
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="packet-changes" className="flex flex-col gap-2">
        <h3 id="packet-changes" className="text-sm font-semibold">
          {t('review.changes')}
        </h3>
        <PacketChanges
          task={task}
          read={filesRead}
          comments={comments}
          onComment={(comment) =>
            setComments((now) => ({
              ...now,
              [reviews.commentKey(comment.path, comment.line)]: comment,
            }))
          }
          onRemove={(key) =>
            setComments((now) =>
              Object.fromEntries(Object.entries(now).filter(([each]) => each !== key)),
            )
          }
        />
      </section>

      <CopyConflicts
        review={review}
        name={name}
        picks={picks}
        onPick={(path, pick) => setPicks((now) => ({ ...now, [path]: pick }))}
      />

      <section
        aria-labelledby="packet-decide"
        className="flex flex-col gap-3 rounded-lg border bg-muted/30 p-4"
      >
        <h3 id="packet-decide" className="text-sm font-semibold">
          {t('review.decide')}
        </h3>
        <Textarea
          aria-label={t('review.note', { name })}
          placeholder={t('review.notePlaceholder')}
          value={note}
          maxLength={4000}
          onChange={(event) => setNote(event.target.value)}
          className="min-h-16 bg-background"
        />
        {!specPicked && (
          <p className="text-xs text-muted-foreground">{t('review.spec.waitsForPicks')}</p>
        )}
        {uncommitted && !task.desk && !answer && <Uncommitted uncommitted={uncommitted} />}
        {conflict && (
          <p className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-xs">
            {t('review.mergeConflict', { into: conflict.into, files: conflict.files, name })}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="secondary"
            disabled={busy || (count === 0 && !note.trim())}
            onClick={() => void send()}
          >
            {count > 0 ? t('review.sendComments', { count, name }) : t('review.requestChanges')}
          </Button>
          <span className="flex-1" />
          {/* The floor director's desk stays open: it is never shipped, kept or dropped. */}
          {!task.desk && answer && (
            <Button
              size="sm"
              disabled={busy || closing.closing}
              onClick={() => closing.close(task)}
            >
              <CheckCircle2 />
              {t('review.closeAnswer')}
            </Button>
          )}
          {!task.desk && !answer && (
            <>
              {task.worktree ? (
                <>
                  {conflict && worktree && (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busy}
                      onClick={() => void sendBack(worktree.branch, conflict)}
                    >
                      <Undo2 />
                      {t('review.sendBackToResolve')}
                    </Button>
                  )}
                  {/* After a conflict, merging again would conflict again: keeping the branch is the way on. */}
                  <Button
                    size="sm"
                    variant={conflict ? 'outline' : 'default'}
                    disabled={busy || !specPicked}
                    onClick={() => void ship('merge')}
                  >
                    <GitMerge />
                    {uncommitted
                      ? base
                        ? t('review.commitAndMergeInto', { base })
                        : t('review.commitAndMerge')
                      : base
                        ? t('review.mergeInto', { base })
                        : t('review.merge')}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy || !specPicked}
                    onClick={() => void ship('pullRequest')}
                  >
                    <GitPullRequest />
                    {t(uncommitted ? 'review.commitAndPullRequest' : 'review.pullRequest')}
                  </Button>
                  <Button
                    size="sm"
                    variant={conflict ? 'default' : 'outline'}
                    disabled={busy}
                    onClick={() =>
                      void shipping(() => run('tasks.keep', { taskId: task.id, ...commit }))
                    }
                  >
                    <Archive />
                    {t(uncommitted ? 'review.commitAndKeep' : 'review.keep')}
                  </Button>
                </>
              ) : (
                <Button
                  size="sm"
                  disabled={busy || !allPicked(review, picks) || !specPicked}
                  onClick={() => void ship('accept')}
                >
                  <CheckCircle2 />
                  {t('review.accept')}
                </Button>
              )}
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => void act(() => run('tasks.drop', { taskId: task.id }))}
              >
                <Trash2 />
                {t('review.drop')}
              </Button>
            </>
          )}
        </div>
      </section>
    </article>
  );
}
