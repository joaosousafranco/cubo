import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { WrittenOutTexts } from '@cubo/contract/kernel/WrittenOutTexts';
import { useInjection } from '@jsfsi-core/ts-react';
import { MessageCircleQuestion, Send } from 'lucide-react';
import { type ReactNode, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Answers } from '../../../domain/models/Answers';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { Button } from '../primitives/button';
import { Textarea } from '../primitives/textarea';
import { cn } from '../primitives/utils';

/** Stands for the answer of the user's own among the ones offered. */
const OTHER = Symbol('other');

type Answer = string | typeof OTHER;

type Question = NonNullable<TaskView['needsReply']>[number];

/** The answer the agent recommends for a question, when it is one of the answers offered. */
function recommendedOf(question: Question): string | undefined {
  const { recommended } = question;
  return recommended !== undefined && question.options.includes(recommended)
    ? recommended
    : undefined;
}

/**
 * The questions the last turn's reply asks the user, each with the short answers the reply names and always Other, which
 * opens a box for an answer of the user's own; an open question, which names none, has only the box. The answer the
 * agent recommends opens picked and starred. The answers given go to the task as one message.
 */
export function NeedsQuestions({
  task,
  personName,
  embedded,
  actions,
}: {
  task: TaskView;
  personName: string;
  embedded?: boolean;
  actions?: ReactNode;
}) {
  const selectors = useInjection(OfficeSelectors);
  const questions = task.needsReply ?? [];
  // An answer already queued is on its way, so the card has nothing left to ask; taking it back brings the card back.
  if (!selectors.needsReply(task)) return null;
  return (
    <QuestionsCard
      key={JSON.stringify(questions)}
      taskId={task.id}
      questions={questions}
      personName={personName}
      embedded={embedded}
      actions={actions}
    />
  );
}

/** The card for one set of questions: a new set opens it afresh, on its own recommendations. */
function QuestionsCard({
  taskId,
  questions,
  personName,
  embedded,
  actions,
}: {
  taskId: string;
  questions: readonly Question[];
  personName: string;
  embedded?: boolean;
  actions?: ReactNode;
}) {
  const replies = useInjection(Answers);
  const texts = useInjection(WrittenOutTexts);
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const noteId = useId();
  const [answers, setAnswers] = useState<Readonly<Record<number, Answer>>>(() =>
    Object.fromEntries(
      questions.flatMap((question, index) => {
        const recommended = recommendedOf(question);
        return recommended === undefined ? [] : [[index, recommended]];
      }),
    ),
  );
  const [sending, setSending] = useState(false);
  const [own, setOwn] = useState<Readonly<Record<number, string>>>({});
  const given = (question: Question, index: number) => {
    const answer = question.options.length === 0 ? OTHER : answers[index];
    return answer === OTHER ? (own[index] ?? '').trim() : (answer ?? '');
  };
  const picked = questions.flatMap((question, index) => {
    const answer = given(question, index);
    return answer ? [{ question: question.text, answer }] : [];
  });
  const sendAnswers = async () => {
    setSending(true);
    await run('tasks.send', { taskId, text: replies.replyText(picked) });
    setSending(false);
  };
  const pick = (index: number, answer: Answer) =>
    setAnswers((current) => {
      const { [index]: previous, ...rest } = current;
      return previous === answer ? rest : { ...rest, [index]: answer };
    });
  // The ring stands off the chip on the card's colour, so it shows on a picked chip's solid fill as on an unpicked one;
  // a word too long for the card breaks rather than overflowing it.
  const chip = (pressed: boolean) =>
    cn(
      'inline-flex max-w-full cursor-pointer items-center gap-1 rounded-md border bg-background px-2.5 py-1 text-left text-xs leading-snug [overflow-wrap:anywhere] hover:bg-accent',
      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
      pressed && 'border-primary bg-primary text-primary-foreground hover:bg-primary/90',
    );
  const ownBox = (index: number, question: Question, autoFocus: boolean) => (
    <Textarea
      autoFocus={autoFocus}
      rows={2}
      aria-label={t('needs.otherAnswer', { question: question.text })}
      placeholder={t('needs.otherHint')}
      value={own[index] ?? ''}
      onChange={(event) => setOwn((current) => ({ ...current, [index]: event.target.value }))}
      className="min-h-0 bg-background text-sm"
    />
  );
  return (
    <section
      aria-label={t('needs.title', { name: personName })}
      className={cn(
        'flex flex-col gap-3 text-sm',
        !embedded && 'rounded-lg border border-warning/60 bg-warning/10 p-3',
      )}
    >
      {!embedded && (
        <h4 className="flex items-center gap-2 font-medium">
          <MessageCircleQuestion className="size-4 shrink-0" />
          {t('needs.title', { name: personName })}
        </h4>
      )}
      <ol className="flex flex-col gap-3">
        {questions.map((question, index) => {
          const recommended = recommendedOf(question);
          const note = `${noteId}-${index}`;
          return (
            <li
              key={question.text}
              className={cn('flex flex-col gap-1.5', index > 0 && 'border-t pt-3')}
            >
              <p>{question.text}</p>
              {question.options.length === 0 ? (
                ownBox(index, question, false)
              ) : (
                <>
                  <div className="flex flex-wrap gap-1.5">
                    {question.options.map((option) => (
                      <button
                        key={option}
                        type="button"
                        aria-pressed={answers[index] === option}
                        aria-describedby={option === recommended ? note : undefined}
                        onClick={() => pick(index, option)}
                        className={chip(answers[index] === option)}
                      >
                        {option === recommended && <span aria-hidden="true">★</span>}
                        {texts.writtenOut(option)}
                      </button>
                    ))}
                    <button
                      type="button"
                      aria-pressed={answers[index] === OTHER}
                      onClick={() => pick(index, OTHER)}
                      className={chip(answers[index] === OTHER)}
                    >
                      {t('needs.other')}
                    </button>
                  </div>
                  {recommended !== undefined && (
                    <p id={note} aria-live="polite" className="text-xs text-muted-foreground">
                      <span aria-hidden="true">★</span>{' '}
                      {answers[index] === recommended
                        ? t('needs.recommends', { name: personName })
                        : t('needs.recommended', {
                            name: personName,
                            answer: texts.writtenOut(recommended),
                          })}
                    </p>
                  )}
                  {answers[index] === OTHER && ownBox(index, question, true)}
                </>
              )}
            </li>
          );
        })}
      </ol>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          disabled={picked.length === 0 || sending}
          onClick={() => void sendAnswers()}
        >
          <Send />
          {picked.length === 0 ? t('needs.sendNone') : t('needs.send', { count: picked.length })}
        </Button>
        {actions}
      </div>
    </section>
  );
}
