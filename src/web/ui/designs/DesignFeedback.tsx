import { SendHorizontal } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { DesignView } from '#shared/contract/OfficeSnapshot';

import { taskById } from '../../domain/models/Selectors';
import { useCommand, useSnapshot } from '../app/OfficeHooks';
import { Button } from '../components/primitives/button';
import { Textarea } from '../components/primitives/textarea';

/** Where on a design the user's words are about. */
export type FeedbackPlace = { readonly optionId?: string; readonly screenId?: string; readonly slideId?: string };

/**
 * What the user wants changed on the part of the design they look at, written to whoever drew it: it reaches their task
 * as a message naming that part. A task that is over takes no more.
 */
export function DesignFeedback({ design, place, where }: { design: DesignView; place: FeedbackPlace; where: string }) {
  const { t } = useTranslation();
  const run = useCommand();
  const task = taskById(useSnapshot(), design.taskId);
  const [text, setText] = useState('');
  const [sent, setSent] = useState(false);
  if (!task || task.status === 'closed') {
    return <p className="border-t p-3 text-xs text-muted-foreground">{t('designs.over', { name: design.by })}</p>;
  }
  const send = async (event?: FormEvent) => {
    event?.preventDefault();
    const said = text.trim();
    if (!said) return;
    const [, failure] = await run('designs.feedback', { designId: design.id, text: said, ...place });
    if (failure) return;
    setText('');
    setSent(true);
  };
  const label = t('designs.feedback', { name: design.by, where });
  return (
    <form onSubmit={send} className="flex flex-col gap-1 border-t p-3">
      <div className="flex items-end gap-2">
        <Textarea
          aria-label={label}
          placeholder={label}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setSent(false);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) void send(event);
          }}
          className="max-h-32 min-h-10 resize-none"
        />
        <Button type="submit" size="icon" aria-label={t('designs.send')} disabled={!text.trim()}>
          <SendHorizontal />
        </Button>
      </div>
      <p aria-live="polite" className="text-xs text-muted-foreground">
        {sent ? t('designs.sent', { name: design.by }) : t('designs.feedbackHint')}
      </p>
    </form>
  );
}
