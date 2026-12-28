import type { ToolKind } from '@cubo/contract/kernel/AgentActivity';
import { LEFT_OUT_NOTICE } from '@cubo/contract/kernel/FolderAccess';
import type { PermissionReview } from '@cubo/contract/kernel/RuleReview';
import type { ColleagueOrigin, TranscriptEntry } from '@cubo/contract/kernel/Transcript';
import { WrittenOutTexts } from '@cubo/contract/kernel/WrittenOutTexts';
import { useInjection } from '@jsfsi-core/ts-react';
import {
  Brain,
  Building2,
  ChevronRight,
  ClipboardList,
  Clock,
  FileDiff,
  FilePen,
  FileSearch,
  Globe,
  Info,
  MessageSquareReply,
  ShieldAlert,
  ShieldCheck,
  SquareTerminal,
  Trash2,
  TriangleAlert,
  Wrench,
} from 'lucide-react';
import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { ColleagueMessages } from '../../../domain/models/ColleagueMessages';
import { LineDiff } from '../../../domain/models/LineDiff';
import { Repeats } from '../../../domain/models/Repeats';
import { SentenceRules } from '../../../domain/models/SentenceRules';
import { TokenUsage } from '../../../domain/models/TokenUsage';
import { useOfficeView } from '../../app/OfficeHooks';
import { SentAttachments } from '../attachments/AttachmentChips';
import { Markdown } from '../Markdown';
import { cn } from '../primitives/utils';
import { RuleReviewNote } from '../rules/RuleReviewNote';
import { agentsName } from './answerLabel';
import { cutText, oneLine } from './cutText';

const TOOL_ICON: Partial<Record<ToolKind, typeof Wrench>> = {
  read: FileSearch,
  search: FileSearch,
  edit: FilePen,
  delete: Trash2,
  move: FilePen,
  execute: SquareTerminal,
  think: Brain,
  fetch: Globe,
};

const NOTICE_KEYS = {
  'office:interrupted': 'drawer.notice.interrupted',
  'office:session-not-resumed': 'drawer.notice.notResumed',
  'office:mode-set-back': 'drawer.notice.modeSetBack',
  'office:mode-not-kept': 'drawer.notice.modeNotKept',
  'office:no-asking-mode': 'drawer.notice.noAskingMode',
  'office:turn-interrupted': 'drawer.notice.turnInterrupted',
  'office:turn-stalled': 'drawer.notice.turnStalled',
  'office:turn-stalled-stopped': 'drawer.notice.turnStalledStopped',
  'office:kept-message-dropped': 'drawer.notice.keptMessageDropped',
  'office:packet-failed': 'drawer.notice.packetFailed',
  'office:rewound': 'drawer.notice.rewound',
  'office:started-fresh': 'drawer.notice.startedFresh',
  'office:chat-stopped': 'drawer.notice.chatStopped',
  'office:chat-not-resumed': 'drawer.notice.chatNotResumed',
  'office:access-in-place': 'drawer.notice.accessInPlace',
  'office:worktree-in-place': 'drawer.notice.worktreeInPlace',
  'office:access-cancelled': 'drawer.notice.accessCancelled',
  'office:workshop-write-refused': 'drawer.notice.workshopWriteRefused',
  'office:workshop-write-refused-size': 'drawer.notice.workshopWriteRefusedSize',
} as const;

const isNoticeCode = (text: string): text is keyof typeof NOTICE_KEYS =>
  Object.hasOwn(NOTICE_KEYS, text);

/** A notice in the reader's language: one of the office's codes, the paths left out of a copy, or the text as it is. */
function useNoticeText(): (text: string) => string {
  const { t } = useTranslation();
  return (text) => {
    if (isNoticeCode(text)) return t(NOTICE_KEYS[text]);
    const [code, ...paths] = text.split('\n');
    if (code === LEFT_OUT_NOTICE && paths.length > 0) {
      return t('drawer.notice.leftOut', { count: paths.length, paths: paths.join(', ') });
    }
    return text;
  };
}

type ToolEntry = Extract<TranscriptEntry, { kind: 'tool' }>;

function ToolCall({ entry }: { entry: ToolEntry }) {
  const lineDiff = useInjection(LineDiff);
  const texts = useInjection(WrittenOutTexts);
  const { t } = useTranslation();
  const Icon = TOOL_ICON[entry.toolKind] ?? Wrench;
  const hasDetails = Boolean(entry.output) || entry.diffs.length > 0;
  const summary = (
    <span className="flex min-w-0 flex-1 items-center gap-2">
      <Icon className="size-4 shrink-0 text-muted-foreground" />
      <span className="truncate font-mono text-xs">{oneLine(texts.writtenOut(entry.title))}</span>
      <span
        className={cn(
          'ml-auto shrink-0 rounded-full px-1.5 text-[11px]',
          entry.status === 'failed'
            ? 'bg-destructive/15 text-destructive'
            : 'bg-muted text-muted-foreground',
        )}
      >
        {t(`drawer.tool.${entry.status}`)}
      </span>
    </span>
  );
  if (!hasDetails)
    return <div className="flex items-center gap-2 rounded-lg border px-3 py-2">{summary}</div>;
  return (
    <details className="group rounded-lg border">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2">
        <ChevronRight className="size-3.5 shrink-0 transition-transform group-open:rotate-90" />
        {summary}
      </summary>
      <div className="flex flex-col gap-2 border-t p-3">
        {entry.locations.length > 0 && (
          <p className="font-mono text-[11px] text-muted-foreground">
            {entry.locations.join(', ')}
          </p>
        )}
        {entry.output && (
          <pre className="max-h-72 overflow-auto rounded-md bg-muted p-2 font-mono text-xs whitespace-pre-wrap">
            {entry.output}
          </pre>
        )}
        {entry.diffs.map((diff) => (
          <figure key={diff.path} className="overflow-hidden rounded-md border">
            <figcaption className="flex items-center gap-2 bg-muted px-2 py-1 font-mono text-[11px]">
              <FileDiff className="size-3.5" />
              {diff.path}
            </figcaption>
            <pre className="max-h-80 overflow-auto font-mono text-xs">
              {lineDiff.lineDiff(diff.oldText, diff.newText).map((line, index) => (
                <div
                  // biome-ignore lint/suspicious/noArrayIndexKey: lines of a diff have no identity besides their place
                  key={index}
                  data-diff={line.kind}
                  className={cn(
                    'px-2',
                    line.kind === 'added' && 'bg-success/15',
                    line.kind === 'removed' && 'bg-destructive/10 text-destructive',
                  )}
                >
                  {line.kind === 'added' ? '+ ' : line.kind === 'removed' ? '- ' : '  '}
                  {line.text}
                </div>
              ))}
            </pre>
          </figure>
        ))}
      </div>
    </details>
  );
}

/** A colleague's brief, or a colleague's report: who sent it and what they wrote. */
/** A nudge the office itself sent the agent, such as asking a lead to share the task out: not something the user said. */
function OfficeNote({ text }: { text: string }) {
  const { t } = useTranslation();
  return (
    <aside className="max-w-[85%] rounded-xl border border-dashed px-4 py-3 text-sm text-muted-foreground">
      <header className="mb-1 flex items-center gap-2 text-xs font-medium">
        <Building2 className="size-3.5" />
        {t('drawer.fromOffice')}
      </header>
      <Markdown text={text} />
    </aside>
  );
}

function ColleagueCard({ text, from }: { text: string; from: ColleagueOrigin }) {
  const colleagueMessages = useInjection(ColleagueMessages);
  const { t } = useTranslation();
  const message = colleagueMessages.colleagueMessage(text, from);
  const Icon = message.kind === 'brief' ? ClipboardList : MessageSquareReply;
  return (
    <article className="max-w-[85%] rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 text-sm">
      <header className="mb-1 flex items-center gap-2 text-xs font-medium text-brand">
        <Icon className="size-3.5" />
        {t(message.kind === 'brief' ? 'drawer.briefFrom' : 'drawer.reportFrom', {
          name: message.name,
        })}
      </header>
      {message.body ? (
        <Markdown text={message.body} />
      ) : (
        <p className="text-muted-foreground italic">{t('drawer.noReply')}</p>
      )}
    </article>
  );
}

/** A repeat's run in the conversation: a marker with its number, and what the run asked. */
function ScheduledRunMarker({
  number,
  instruction,
  event,
}: {
  number: number;
  instruction: string;
  event: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col items-center gap-1 text-center text-xs text-muted-foreground">
      <p className="flex items-center gap-1.5 font-medium text-brand">
        <Clock className="size-3.5" />
        {t(event ? 'repeat.eventRun' : 'repeat.scheduledRun', { n: number })}
      </p>
      <p className="max-w-[85%] whitespace-pre-wrap">{instruction}</p>
    </div>
  );
}

/** A compaction the office ran, as a line by Cubo: how much smaller the context got, and whether the agent went on. */
function CompactionLine({ entry }: { entry: Extract<TranscriptEntry, { kind: 'compaction' }> }) {
  const tokenUsage = useInjection(TokenUsage);
  const { t, i18n } = useTranslation();
  const tokens = (count: number) => tokenUsage.formatTokens(count, i18n.language);
  const said = () => {
    if (entry.failed)
      return t(
        entry.after === undefined ? 'drawer.compaction.unfinished' : 'drawer.compaction.failed',
      );
    const done =
      entry.after === undefined
        ? t('drawer.compaction.done')
        : t('drawer.compaction.sized', {
            before: tokens(entry.before),
            after: tokens(entry.after),
          });
    return entry.reason === 'mid-turn' ? `${done}${t('drawer.compaction.continued')}` : done;
  };
  return (
    <p
      data-office-entry=""
      className="flex items-center justify-center gap-2 text-center text-xs text-muted-foreground"
    >
      <Building2 className="size-3.5 shrink-0" />
      {said()}
    </p>
  );
}

/**
 * A permission or a question once decided, in one line. What was decided is in the office's words, with the harness's
 * name for the answer marked as its own where it says something else; a question's answer is the agent's words.
 */
function DecidedLine({ entry }: { entry: Extract<TranscriptEntry, { kind: 'permission' }> }) {
  const texts = useInjection(WrittenOutTexts);
  const { t } = useTranslation();
  const rules = useInjection(SentenceRules);
  const inForce = useOfficeView((snapshot) => rules.inForce(snapshot));
  const answer = entry.outcome.endsWith('allowed') ? 'allow' : 'deny';
  const name = entry.optionName ?? '';
  // The floor director only answers questions, so their name marks one an older entry did not.
  const question = entry.question || Boolean(entry.answeredBy);
  const chosen = question ? texts.writtenOut(name) : agentsName(t, texts, answer, name);
  const line = (
    <p className="flex items-center gap-2 text-xs text-muted-foreground">
      <ShieldCheck className="size-3.5 shrink-0" />
      <span className="truncate">
        {oneLine(texts.writtenOut(cutText(t, entry.title, entry.titleCut)))}
      </span>
      <span className="ml-auto max-w-[60%] shrink-0 text-right font-medium [overflow-wrap:anywhere]">
        {t(`drawer.permissionOutcome.${entry.outcome}`)}
        {chosen && (
          <>
            {' · '}
            {!question && `${t('drawer.calledByAgent')} `}
            <bdi>{oneLine(chosen)}</bdi>
          </>
        )}
        {entry.answeredBy ? ` · ${t('drawer.answeredBy', { name: entry.answeredBy })}` : ''}
      </span>
    </p>
  );
  if (!inForce || !entry.review) return line;
  return (
    <div className="flex flex-col gap-1">
      {line}
      <ReviewedBy review={entry.review} rule={entry.reviewRule ?? entry.rule} />
    </div>
  );
}

/** The rule reviewer's part in a decided request: what it came to, and on which model, in how long. */
function ReviewedBy({ review, rule }: { review: PermissionReview; rule?: string }) {
  const { t, i18n } = useTranslation();
  const texts = useInjection(WrittenOutTexts);
  const seconds = new Intl.NumberFormat(i18n.language, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  const asked =
    review.harnessId === undefined && !review.cached
      ? [t('ruleReview.noModel')]
      : [
          review.model ? oneLine(texts.writtenOut(review.model)) : t('ruleReview.defaultModel'),
          review.cached
            ? t('ruleReview.again')
            : t('ruleReview.seconds', { seconds: seconds.format(review.ms / 1000) }),
        ];
  return (
    <div className="ml-5 border-l-2 pl-3 text-xs text-muted-foreground">
      <RuleReviewNote review={review} rule={rule} />
      <p>{[t('ruleReview.name'), ...asked].join(' · ')}</p>
    </div>
  );
}

/** Memoised: a transcript that grows draws only its new entries; an entry kept from before is the same object. */
export const TranscriptEntryView = memo(function TranscriptEntryView({
  entry,
}: {
  entry: TranscriptEntry;
}) {
  const repeats = useInjection(Repeats);
  const { t } = useTranslation();
  const noticeText = useNoticeText();
  switch (entry.kind) {
    case 'user': {
      if (entry.from?.kind === 'office') return <OfficeNote text={entry.text} />;
      if (entry.from) return <ColleagueCard text={entry.text} from={entry.from} />;
      const run = repeats.scheduledRun(entry.text);
      if (run)
        return (
          <ScheduledRunMarker number={run.number} instruction={run.instruction} event={run.event} />
        );
      return (
        <div className="ml-auto max-w-[85%] rounded-2xl rounded-br-sm border border-primary/20 bg-primary/10 px-4 py-2 text-sm whitespace-pre-wrap text-foreground">
          {entry.text}
          {entry.attachments && <SentAttachments attachments={entry.attachments} />}
        </div>
      );
    }
    case 'agent':
      return <Markdown text={entry.text} />;
    case 'thought':
      return (
        <details className="text-muted-foreground">
          <summary className="flex cursor-pointer list-none items-center gap-1.5 text-xs font-medium">
            <Brain className="size-3.5" />
            {t('drawer.thinking')}
          </summary>
          <p className="mt-1 border-l-2 pl-3 text-xs whitespace-pre-wrap">{entry.text}</p>
        </details>
      );
    case 'tool':
      return <ToolCall entry={entry} />;
    case 'notice': {
      const Icon = entry.severity === 'info' ? Info : TriangleAlert;
      return (
        <p
          className={cn(
            'flex items-center justify-center gap-2 text-center text-xs',
            entry.severity === 'error' ? 'text-destructive' : 'text-muted-foreground',
          )}
        >
          <Icon className="size-3.5 shrink-0" />
          {noticeText(entry.text)}
        </p>
      );
    }
    case 'compaction':
      return <CompactionLine entry={entry} />;
    case 'unpaired':
      return (
        <p className="flex items-center justify-center gap-2 text-center text-xs text-muted-foreground">
          <ShieldAlert className="size-3.5 shrink-0" />
          {t('drawer.notFromConsole')}
        </p>
      );
    case 'permission':
      return <DecidedLine entry={entry} />;
  }
});
