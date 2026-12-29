import type { UsageReportView } from '@cubo/contract/contract/Usage';
import { WrittenOutTexts } from '@cubo/contract/kernel/WrittenOutTexts';
import { useInjection } from '@jsfsi-core/ts-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import {
  CATCH_UP_RANGES,
  type CatchUpRange,
  LEFT_AT,
  type Loop,
  type Problem,
  type Waiting,
} from '../../../domain/models/CatchUp';
import { CatchUpReport } from '../../../domain/models/CatchUpReport';
import { TokenUsage } from '../../../domain/models/TokenUsage';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { PreferencesService } from '../../../domain/services/preferences-service/PreferencesService';
import { useSnapshot } from '../../app/OfficeHooks';
import { cutText, oneLine } from '../drawer/cutText';
import { Badge } from '../primitives/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../primitives/dialog';
import { Segmented, SegmentedItem } from '../primitives/segmented';
import { NativeSelect } from '../primitives/select';
import { useDialogs } from './DialogsContext';

const isRange = (value: string): value is CatchUpRange =>
  CATCH_UP_RANGES.some((range) => range === value);

const taskRoom = (task: { readonly floorId: string; readonly id: string }) =>
  `/floors/${task.floorId}/tasks/${task.id}`;

/** A line of the catch-up: what it says and, when there is one, the page it opens. */
type Line = {
  readonly key: string;
  readonly text: string;
  readonly to?: string;
  readonly tag?: string;
};

function Section({
  title,
  lines,
  onOpen,
}: {
  title: string;
  lines: readonly Line[];
  onOpen: (to: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <section aria-label={title} className="flex flex-col gap-1">
      <h3 className="text-sm font-medium">
        {title}
        {lines.length > 0 && (
          <span className="ml-1.5 text-muted-foreground tabular-nums">{lines.length}</span>
        )}
      </h3>
      {lines.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('catchUp.nothing')}</p>
      ) : (
        <ul className="flex flex-col">
          {lines.map((line) => (
            <li key={line.key} className="flex items-center gap-2 text-sm">
              {line.to ? (
                <button
                  type="button"
                  className="min-w-0 cursor-pointer truncate rounded-sm py-0.5 text-left hover:underline"
                  onClick={() => onOpen(line.to!)}
                >
                  {line.text}
                </button>
              ) : (
                <span className="min-w-0 truncate py-0.5">{line.text}</span>
              )}
              {line.tag && (
                <Badge variant="outline" className="shrink-0 font-normal">
                  {line.tag}
                </Badge>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * "What happened since I left?": one summary of what waits for you, what ended, the automations' rounds, what went wrong
 * and the tokens against a usual day. Every line opens its task room, packet or automation; narrow it to one floor.
 */
export function CatchUpDialog({ range: initial }: { range: CatchUpRange }) {
  const catchUpReport = useInjection(CatchUpReport);
  const tokenUsage = useInjection(TokenUsage);
  const { t, i18n } = useTranslation();
  const texts = useInjection(WrittenOutTexts);
  const snapshot = useSnapshot();
  const store = useInjection(OfficeStore);
  const preferences = useInjection(PreferencesService);
  const navigate = useNavigate();
  const { closeDialog } = useDialogs();
  const [range, setRange] = useState(initial);
  const [floorId, setFloorId] = useState('');
  const [report, setReport] = useState<{
    readonly floorId: string;
    readonly report?: UsageReportView;
  }>();
  const [now] = useState(() => Date.now());
  const since = catchUpReport.sinceOf(range, now, preferences.recall(LEFT_AT));
  const caught = catchUpReport.catchUp(snapshot, since, floorId || undefined);
  const firstFloor = snapshot.floors[0]?.id;
  const tokens = (count: number) => tokenUsage.formatTokens(count, i18n.language);

  useEffect(() => {
    let live = true;
    void store.usage
      .usage({ period: 'week', by: 'day', ...(floorId ? { floorId } : {}) })
      .then(([answer]) => {
        if (live) setReport({ floorId, ...(answer ? { report: answer } : {}) });
      });
    return () => {
      live = false;
    };
  }, [store, floorId]);

  const open = (to: string) => {
    closeDialog();
    navigate(to);
  };

  const waitingLine = (item: Waiting): Line => {
    if (item.kind === 'packet') {
      return {
        key: `packet:${item.task.id}`,
        text: t('catchUp.packet', { title: item.task.title }),
        to: `/review?packet=${item.task.id}`,
      };
    }
    if (item.kind === 'playbook') {
      const playbook = item.task.playbook!;
      return {
        key: `playbook:${item.task.id}`,
        text: t(playbook.state === 'blocked' ? 'catchUp.blocked' : 'catchUp.yourStep', {
          title: item.task.title,
          playbook: playbook.title,
        }),
        to: taskRoom(item.task),
      };
    }
    const { decision } = item;
    switch (decision.kind) {
      case 'permission':
        return {
          key: decision.key,
          text: t('catchUp.permission', {
            title: oneLine(cutText(t, decision.title, decision.titleCut)),
            count: decision.asks.length,
          }),
          to: taskRoom(decision.asks[0]!.task),
        };
      case 'question':
        return {
          key: decision.key,
          text: t('catchUp.question', { title: decision.task.title }),
          to: taskRoom(decision.task),
        };
      case 'proposal':
        return {
          key: decision.key,
          text: t('catchUp.proposal', { title: decision.task.title }),
          to: taskRoom(decision.task),
        };
      case 'rule': {
        const ruleFloor = decision.rule.floorId ?? firstFloor;
        return {
          key: decision.key,
          text: t('catchUp.rule', { title: oneLine(texts.writtenOut(decision.rule.title)) }),
          ...(ruleFloor ? { to: '/library?tab=rules' } : {}),
        };
      }
      case 'tool': {
        const asked = snapshot.tasks.find((task) => decision.proposal.taskIds.includes(task.id));
        return {
          key: decision.key,
          text: t(decision.proposal.state === 'failed' ? 'attention.toolFailed' : 'catchUp.tool', {
            tool: decision.proposal.tool,
          }),
          ...(asked ? { to: taskRoom(asked) } : {}),
        };
      }
    }
  };

  const loopLine = (loop: Loop): Line => ({
    key: `loop:${loop.task.id}`,
    text: t('catchUp.loop', {
      title: loop.task.title,
      worked: loop.worked,
      quiet: loop.quiet,
      missed: loop.missed,
    }),
    to: `/floors/${loop.task.floorId}/tasks?view=automations`,
    ...(loop.tokens > 0 ? { tag: t('catchUp.loopTokens', { tokens: tokens(loop.tokens) }) } : {}),
  });

  const problemLine = (problem: Problem): Line =>
    problem.kind === 'failed'
      ? {
          key: `failed:${problem.task.id}`,
          text: t('catchUp.failed', { title: problem.task.title }),
          to: taskRoom(problem.task),
        }
      : {
          key: `notice:${problem.notice.id}`,
          text: t('catchUp.restarted', { count: problem.notice.count }),
        };

  const quiet =
    caught.waiting.length + caught.ended.length + caught.loops.length + caught.problems.length ===
    0;
  const counted = report?.floorId === floorId ? report : undefined;
  const spent = counted?.report ? catchUpReport.tokensSince(counted.report, since) : undefined;

  return (
    <Dialog open onOpenChange={(isOpen) => !isOpen && closeDialog()}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t(`catchUp.title.${range}`)}</DialogTitle>
          <DialogDescription>
            {t('catchUp.since', {
              at: new Date(since).toLocaleString(i18n.language, {
                weekday: 'short',
                hour: '2-digit',
                minute: '2-digit',
              }),
            })}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            type="single"
            value={range}
            onValueChange={(next) => isRange(next) && setRange(next)}
            aria-label={t('catchUp.range')}
          >
            {CATCH_UP_RANGES.map((each) => (
              <SegmentedItem key={each} value={each}>
                {t(`catchUp.ranges.${each}`)}
              </SegmentedItem>
            ))}
          </Segmented>
          {snapshot.floors.length > 1 && (
            <NativeSelect
              aria-label={t('catchUp.floor')}
              value={floorId}
              onChange={(event) => setFloorId(event.target.value)}
              className="w-auto"
            >
              <option value="">{t('catchUp.allFloors')}</option>
              {snapshot.floors.map((floor) => (
                <option key={floor.id} value={floor.id}>
                  {floor.name}
                </option>
              ))}
            </NativeSelect>
          )}
        </div>
        {quiet && <p className="text-sm">{t('catchUp.quiet')}</p>}
        <Section
          title={t('catchUp.waiting')}
          lines={caught.waiting.map(waitingLine)}
          onOpen={open}
        />
        <Section
          title={t('catchUp.ended')}
          lines={caught.ended.map((task) => ({
            key: task.id,
            text: task.title,
            to: taskRoom(task),
            tag: t(`catchUp.outcome.${task.outcome!}`),
          }))}
          onOpen={open}
        />
        <Section title={t('catchUp.loops')} lines={caught.loops.map(loopLine)} onOpen={open} />
        <Section
          title={t('catchUp.problems')}
          lines={caught.problems.map(problemLine)}
          onOpen={open}
        />
        <section aria-label={t('catchUp.tokens')} className="flex flex-col gap-1">
          <h3 className="text-sm font-medium">{t('catchUp.tokens')}</h3>
          <p className="text-sm text-muted-foreground">
            {spent
              ? t('catchUp.tokensSince', {
                  tokens: tokens(spent.tokens),
                  usual: tokens(spent.usual),
                })
              : counted
                ? t('catchUp.nothing')
                : t('catchUp.tokensLoading')}
          </p>
        </section>
      </DialogContent>
    </Dialog>
  );
}
