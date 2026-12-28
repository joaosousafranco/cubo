import type { PermissionRequestView } from '@cubo/contract/contract/OfficeSnapshot';
import { WrittenOutTexts } from '@cubo/contract/kernel/WrittenOutTexts';
import { useInjection } from '@jsfsi-core/ts-react';
import { MessageCircleQuestion, ShieldQuestion } from 'lucide-react';
import { type ReactNode, useId } from 'react';
import { useTranslation } from 'react-i18next';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { SentenceRules } from '../../../domain/models/SentenceRules';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useOfficeView } from '../../app/OfficeHooks';
import { Button } from '../primitives/button';
import { cn } from '../primitives/utils';
import { RuleReviewNote } from '../rules/RuleReviewNote';
import { UncheckedBlocks } from '../rules/UncheckedBlocks';
import { useAllowConfirmation } from '../rules/useAllowConfirmation';
import { IntendedChange } from '../spec/IntendedChange';
import { answerLabel } from './answerLabel';
import { cutText, titleLines } from './cutText';
import { FolderAccessCard } from './FolderAccessCard';
import { PageAddresses } from './PageAddresses';
import { singlePress } from './singlePress';
import { whyNoAllow } from './whyNoAllow';

/** The question a task's agent is waiting on, with its own answers as buttons. */
export function PermissionCard({
  taskId,
  request,
  personName,
}: {
  taskId: string;
  request: PermissionRequestView;
  personName: string;
}) {
  const { run } = useInjection(OfficeStore);
  return (
    <RequestCard
      request={request}
      personName={personName}
      aside={request.planApproval && <PlanSpecChange taskId={taskId} />}
      onAnswer={(optionId) => void run('tasks.answer', { taskId, cardId: request.id, optionId })}
    />
  );
}

/**
 * With a plan to approve, the task's intended change to the floor's spec, which approving the plan approves; shown in a
 * bounded box that scrolls, so the answers below it stay in reach.
 */
function PlanSpecChange({ taskId }: { taskId: string }) {
  const { t } = useTranslation();
  const selectors = useInjection(OfficeSelectors);
  const change = useOfficeView((snapshot) => selectors.specChangeOf(snapshot, taskId));
  const heading = useId();
  if (!change || change.deltas.length === 0) {
    return <p className="text-sm text-muted-foreground">{t('spec.change.none')}</p>;
  }
  // Bounded and scrolling (and focusable, so a keyboard scrolls it too): a long change never pushes the answers away.
  return (
    <section
      aria-labelledby={heading}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region takes focus so the keyboard can scroll it
      tabIndex={0}
      className="flex max-h-64 flex-col gap-2 overflow-y-auto rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      <h4
        id={heading}
        className="text-xs font-semibold tracking-wide text-muted-foreground uppercase"
      >
        {t('spec.change.heading')}
      </h4>
      <IntendedChange change={change} />
    </section>
  );
}

/** The answers as the agent gave them; where care is called for, none that allows comes first. */
function answersInOrder(options: PermissionRequestView['options'], careful: boolean) {
  if (!careful) return options;
  const allows = (kind: string) => Number(kind.startsWith('allow'));
  return [...options].sort((a, b) => allows(a.kind) - allows(b.kind));
}

/** A permission or a question an agent waits on, whoever answers it, with what goes with it (`aside`) above its answers. */
export function RequestCard({
  request,
  personName,
  aside,
  embedded,
  onAnswer,
}: {
  request: PermissionRequestView;
  personName: string;
  aside?: ReactNode;
  embedded?: boolean;
  onAnswer: (optionId: string) => void;
}) {
  const { t } = useTranslation();
  const texts = useInjection(WrittenOutTexts);
  const note = useId();
  const rules = useInjection(SentenceRules);
  const inForce = useOfficeView((snapshot) => rules.inForce(snapshot));
  const unchecked = useOfficeView((snapshot) => rules.uncheckedBlocks(snapshot, [request]));
  // Where rules that block were not fully checked, the person is the only check: nothing leads them to Allow.
  const careful = unchecked.length > 0;
  // Where it cannot be read in full and rules went unchecked, the office takes no Allow for it.
  const denyOnly = whyNoAllow(request);
  const answers = denyOnly
    ? request.options.filter((option) => !option.kind.startsWith('allow'))
    : request.options;
  const { confirmFirst, confirmation } = useAllowConfirmation(request.id);
  const answered = (option: PermissionRequestView['options'][number], button: HTMLElement) => {
    if (careful && option.kind.startsWith('allow')) confirmFirst(() => onAnswer(option.id), button);
    else onAnswer(option.id);
  };
  const review = inForce && request.review && (
    <div className="rounded-md border-l-4 border-warning bg-background p-2 text-sm">
      <p className="text-xs font-semibold text-muted-foreground">{t('ruleReview.name')}</p>
      <RuleReviewNote review={request.review} rule={request.review.rule} onCard />
    </div>
  );
  if (request.access) {
    return (
      <FolderAccessCard
        request={request}
        access={request.access}
        review={review}
        personName={personName}
        onAnswer={onAnswer}
      />
    );
  }
  const heading = t(request.question ? 'drawer.question' : 'drawer.permission', {
    name: personName,
  });
  const Icon = request.question ? MessageCircleQuestion : ShieldQuestion;
  // A question's choices weigh the same; a permission's allow stands out.
  const variant = (kind: string) =>
    kind.startsWith('allow')
      ? request.question || careful
        ? 'outline'
        : 'default'
      : request.question
        ? 'ghost'
        : 'outline';
  return (
    // A card that replaces another is new on the page, so a key held on the one before answers nothing.
    <section
      key={request.id}
      aria-label={heading}
      className={cn(
        'flex flex-col gap-3',
        !embedded && 'rounded-xl border-2 border-warning bg-warning/10 p-4',
      )}
    >
      {!embedded && (
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <Icon className="size-4" />
          {heading}
        </h3>
      )}
      <p className="text-sm font-medium break-words whitespace-pre-wrap">
        {cutText(t, titleLines(request.title), request.titleCut)}
      </p>
      {request.partlyUnread && <p className="text-xs font-medium">{t('attention.partlyUnread')}</p>}
      {request.otherTitle && <p className="text-xs font-medium">{t('attention.otherTitle')}</p>}
      {request.detailCutAt !== undefined && (
        <p className="text-xs font-medium">
          {t('drawer.middleLeftOut', { count: request.detailCut })}
        </p>
      )}
      {review}
      {request.detail && (
        <pre
          className={cn(
            'overflow-auto rounded-md bg-background p-2 font-mono text-xs whitespace-pre-wrap break-words',
            !careful && 'max-h-48',
          )}
        >
          {cutText(t, request.detail, request.detailCut, request.detailCutAt)}
        </pre>
      )}
      <PageAddresses
        page={request.pageAddress}
        link={request.linkAddress}
        form={request.formAddress}
        unread={request.pageUnread}
      />
      {aside}
      {careful && (
        <div className="rounded-md border border-warning bg-background p-2 text-sm font-medium">
          <UncheckedBlocks heading={t('ruleReview.uncheckedCard')} rules={unchecked} />
        </div>
      )}
      {denyOnly && <p className="text-sm font-medium">{t(denyOnly)}</p>}
      <div className="flex flex-wrap gap-2">
        {answersInOrder(answers, careful).map((option, index) => {
          const answer = answerLabel(t, texts, request.question, option);
          const called = answer.called === undefined ? undefined : `${note}-${index}`;
          const describedBy = [called, option.recommended && note].filter(Boolean).join(' ');
          return (
            <Button
              key={option.id}
              size="sm"
              variant={variant(option.kind)}
              aria-describedby={describedBy || undefined}
              {...singlePress((button) => answered(option, button))}
              className="h-auto min-h-8 max-w-full py-1.5 text-left whitespace-normal [overflow-wrap:anywhere]"
            >
              {/* One run of text, so a long label wraps inside the card with the star beside its first word. */}
              <span>
                {option.recommended && (
                  <span aria-hidden="true" className="mr-1.5">
                    ★
                  </span>
                )}
                {answer.label}
                {/* Out of the button's name, and read after it as its description. */}
                {called && (
                  <span id={called} aria-hidden="true" className="block text-[11px] font-normal">
                    <span className="sr-only">{t('drawer.calledByAgent')}</span>{' '}
                    <bdi>{answer.called}</bdi>
                  </span>
                )}
              </span>
            </Button>
          );
        })}
      </div>
      {confirmation}
      {request.options.some((option) => option.recommended) && (
        <p id={note} className="text-xs text-muted-foreground">
          <span aria-hidden="true">★</span> {t('drawer.recommends', { name: personName })}
        </p>
      )}
    </section>
  );
}
