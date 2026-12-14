import { MessageCircleQuestion, Send } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { TaskView } from '#shared/contract/OfficeSnapshot';

import { replyText } from '../../domain/models/Answers';
import { useCommand } from '../app/OfficeHooks';
import { Button } from '../components/primitives/button';
import { Textarea } from '../components/primitives/textarea';
import { cn } from '../components/primitives/utils';

/** Stands for the answer of the user's own among the ones offered. */
const OTHER = Symbol('other');

type Answer = string | typeof OTHER;

/**
 * The questions the last turn's reply asks the user, each with short answers to pick: the ones the reply names, or yes and
 * no, and always Other, which opens a box for an answer of the user's own. The answers given go to the task as one
 * message.
 */
export function NeedsQuestions({ task, personName }: { task: TaskView; personName: string }) {
  const { t } = useTranslation();
  const run = useCommand();
  const [answers, setAnswers] = useState<Readonly<Record<number, Answer>>>({});
  const [own, setOwn] = useState<Readonly<Record<number, string>>>({});
  const questions = task.needsReply ?? [];
  if (task.status !== 'idle' || questions.length === 0) return null;
  const given = (index: number) => {
    const answer = answers[index];
    return answer === OTHER ? (own[index] ?? '').trim() : (answer ?? '');
  };
  const picked = questions.flatMap((question, index) => {
    const answer = given(index);
    return answer ? [{ question: question.text, answer }] : [];
  });
  const pick = (index: number, answer: Answer) =>
    setAnswers((current) => {
      const { [index]: previous, ...rest } = current;
      return previous === answer ? rest : { ...rest, [index]: answer };
    });
  const chip = (pressed: boolean) =>
    cn(
      'cursor-pointer rounded-full border bg-background px-2.5 py-0.5 text-xs hover:bg-accent',
      pressed && 'border-primary bg-primary/10',
    );
  return (
    <section
      aria-label={t('needs.title', { name: personName })}
      className="flex flex-col gap-3 rounded-lg border border-warning/60 bg-warning/10 p-3 text-sm"
    >
      <h4 className="flex items-center gap-2 font-medium">
        <MessageCircleQuestion className="size-4 shrink-0" />
        {t('needs.title', { name: personName })}
      </h4>
      <ol className="flex flex-col gap-3">
        {questions.map((question, index) => (
          <li key={question.text} className="flex flex-col gap-1.5">
            <p>{question.text}</p>
            <div className="flex flex-wrap gap-1.5">
              {(question.options.length > 0 ? question.options : [t('needs.yes'), t('needs.no')]).map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={answers[index] === option}
                  onClick={() => pick(index, option)}
                  className={chip(answers[index] === option)}
                >
                  {option}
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
            {answers[index] === OTHER && (
              <Textarea
                autoFocus
                rows={2}
                aria-label={t('needs.otherAnswer', { question: question.text })}
                placeholder={t('needs.otherHint')}
                value={own[index] ?? ''}
                onChange={(event) => setOwn((current) => ({ ...current, [index]: event.target.value }))}
                className="min-h-0 bg-background text-sm"
              />
            )}
          </li>
        ))}
      </ol>
      <Button
        size="sm"
        className="self-start"
        disabled={picked.length === 0}
        onClick={() => void run('tasks.send', { taskId: task.id, text: replyText(picked) })}
      >
        <Send />
        {t('needs.send', { count: picked.length })}
      </Button>
    </section>
  );
}
