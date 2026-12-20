import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import type { ShipWay } from '@cubo/contract/kernel/Review';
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
  XCircle,
} from 'lucide-react';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { type LineComment, Review } from '../../../domain/models/Review';
import { TokenUsage } from '../../../domain/models/TokenUsage';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useSnapshot } from '../../app/OfficeHooks';
import { useCloseTask } from '../../app/useCloseTask';
import { CacheRate } from '../../components/drawer/TaskRoomParts';
import { Markdown } from '../../components/Markdown';
import { Avatar } from '../../components/people/Avatar';
import { Button } from '../../components/primitives/button';
import { Textarea } from '../../components/primitives/textarea';
import { KeptScriptCard } from '../rules/KeptScriptCard';
import { NotebookEntryCard } from '../rules/NotebookTab';
import { allPicked, CopyConflicts, type Picks } from './CopyConflicts';
import { PacketChanges } from './PacketChanges';
import { allSpecPicked, PacketSpec, type SpecPicks } from './PacketSpec';
import { RaceCompare } from './RaceCompare';

/** The checks the office ran on the work, each with the end of what it printed. */
function Checks({ checks }: { checks: NonNullable<TaskView['review']>['checks'] }) {
  const { t } = useTranslation();
  if (checks.length === 0)
    return <p className="text-sm text-muted-foreground">{t('review.noChecks')}</p>;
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
              {check.output || t('review.noOutput')}
            </pre>
          </details>
        </li>
      ))}
    </ul>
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
  const [changed, setChanged] = useState<number>();
  const onListed = useCallback((files: number) => setChanged(files), []);
  const closing = useCloseTask();
  const review = task.review!;
  const lead = selectors.personById(snapshot, task.staffId);
  const name = lead?.name ?? t('toast.someone');
  const base = selectors.floorById(snapshot, task.floorId)?.git?.baseBranch;
  const count = Object.keys(comments).length;
  const change = selectors.specChangeOf(snapshot, task.id);
  const specPicked = allSpecPicked(change, specPicks);
  // Work that changed no file and no spec is an answer: there is nothing to merge, accept or keep, only to read.
  const answer = changed === 0 && !task.race && (change?.deltas.length ?? 0) === 0;
  const proposals = snapshot.notebook.filter(
    (entry) => !entry.kept && entry.source.kind === 'task' && entry.source.taskId === task.id,
  );
  const scripts = snapshot.scripts.filter(
    (script) => !script.kept && script.source.kind === 'task' && script.source.taskId === task.id,
  );

  const act = async (action: () => Promise<unknown>) => {
    setBusy(true);
    await action();
    setBusy(false);
  };
  const ship = (way: ShipWay) => {
    const outdatedPicks = reviews.outdatedPicks(change, specPicks);
    return act(() =>
      run('tasks.ship', {
        taskId: task.id,
        way,
        ...(Object.keys(picks).length > 0 ? { picks } : {}),
        ...(Object.keys(outdatedPicks).length > 0 ? { specPicks: outdatedPicks } : {}),
      }),
    );
  };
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
        <Checks checks={review.checks} />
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

      <section aria-labelledby="packet-changes" className="flex flex-col gap-2">
        <h3 id="packet-changes" className="text-sm font-semibold">
          {t('review.changes')}
        </h3>
        <PacketChanges
          task={task}
          onListed={onListed}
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
                  <Button
                    size="sm"
                    disabled={busy || !specPicked}
                    onClick={() => void ship('merge')}
                  >
                    <GitMerge />
                    {base ? t('review.mergeInto', { base }) : t('review.merge')}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy || !specPicked}
                    onClick={() => void ship('pullRequest')}
                  >
                    <GitPullRequest />
                    {t('review.pullRequest')}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => void act(() => run('tasks.keep', { taskId: task.id }))}
                  >
                    <Archive />
                    {t('review.keep')}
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
