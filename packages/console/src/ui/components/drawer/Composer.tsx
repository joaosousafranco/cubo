import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import { CornerDownRight, Hand, SendHorizontal } from 'lucide-react';
import { type FormEvent, type KeyboardEvent, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';

import { AttachButton, AttachmentChips } from '../attachments/AttachmentChips';
import { insertAt, useAttachments } from '../attachments/useAttachments';
import { Button } from '../primitives/button';
import { Textarea } from '../primitives/textarea';
import { MicButton } from '../speech/MicButton';

const BUSY = new Set(['queued', 'starting', 'working', 'waiting']);
const WORKING = new Set(['working', 'waiting']);

/**
 * Where you write to the agent. While it works, a message waits in its queue, or steers: it cuts the turn short and goes at
 * once. Interrupt stops only what the person does now.
 */
export function Composer({ task, personName }: { task: TaskView; personName: string }) {
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const draft = useAttachments(text, setText, box);
  if (task.status === 'closed') return null;

  const working = WORKING.has(task.status);
  const submit = async (command: 'tasks.send' | 'tasks.steer') => {
    if (!text.trim() || sending) return;
    setSending(true);
    const attachments = draft.attachments.length > 0 ? { attachments: [...draft.attachments] } : {};
    const [, failure] = await run(command, { taskId: task.id, text, ...attachments });
    setSending(false);
    if (failure) return;
    setText('');
    draft.clear();
  };
  const send = (event?: FormEvent) => {
    event?.preventDefault();
    void submit('tasks.send');
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void send();
    }
  };

  const placeholder = BUSY.has(task.status)
    ? t('drawer.composerQueued', { name: personName })
    : t('drawer.composer', { name: personName });
  return (
    <form
      onSubmit={send}
      onDrop={draft.onDrop}
      onDragOver={draft.onDragOver}
      className="flex flex-col gap-2 border-t bg-background p-4"
    >
      <AttachmentChips draft={draft} />
      <div className="flex items-end gap-2">
        <Textarea
          ref={box}
          aria-label={placeholder}
          placeholder={placeholder}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={onKeyDown}
          onPaste={draft.onPaste}
          className="max-h-48 min-h-11 resize-none"
        />
        <AttachButton draft={draft} disabled={sending} />
        <MicButton
          onText={(words) => setText(insertAt(text, box.current?.selectionStart, words))}
          disabled={sending}
        />
        {working && (
          <>
            <Button
              type="button"
              size="icon"
              variant="outline"
              aria-label={t('drawer.interrupt')}
              title={t('drawer.interruptHint', { name: personName })}
              onClick={() => void run('tasks.interrupt', { taskId: task.id })}
            >
              <Hand />
            </Button>
            <Button
              type="button"
              size="icon"
              variant="outline"
              aria-label={t('drawer.steer')}
              title={t('drawer.steerHint')}
              disabled={!text.trim() || sending}
              onClick={() => void submit('tasks.steer')}
            >
              <CornerDownRight />
            </Button>
          </>
        )}
        <Button
          type="submit"
          size="icon"
          aria-label={t('drawer.send')}
          disabled={!text.trim() || sending}
        >
          <SendHorizontal />
        </Button>
      </div>
    </form>
  );
}
