import { type AttachmentInfo, Attachments } from '@cubo/contract/kernel/Attachments';
import { useInjection } from '@jsfsi-core/ts-react';
import { FileText, Paperclip, X } from 'lucide-react';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '../primitives/button';
import type { AttachmentDraft } from './useAttachments';

/** The Attach button: picks files from the disk. */
export function AttachButton({ draft, disabled }: { draft: AttachmentDraft; disabled?: boolean }) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        data-testid="attach-input"
        onChange={(event) => {
          void draft.add([...(event.target.files ?? [])]);
          event.target.value = '';
        }}
      />
      <Button
        type="button"
        size="icon"
        variant="ghost"
        aria-label={t('attachments.attach')}
        disabled={disabled}
        onClick={() => input.current?.click()}
      >
        <Paperclip />
      </Button>
    </>
  );
}

/** A message's attachments, each with its label and a way to remove it; images show a thumbnail. */
export function AttachmentChips({ draft }: { draft: AttachmentDraft }) {
  const attachmentRules = useInjection(Attachments);
  const { t } = useTranslation();
  const { attachments, problem } = draft;
  if (attachments.length === 0 && !problem) return null;
  const labels = attachmentRules.attachmentLabels(attachments);
  return (
    <div className="flex flex-col gap-2">
      {attachments.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label={t('attachments.list')}>
          {attachments.map((attachment, index) => (
            <li
              key={`${labels[index]}-${attachment.name}`}
              className="flex items-center gap-2 rounded-md border bg-muted/40 py-1 pr-1 pl-1.5 text-xs"
            >
              {attachmentRules.attachmentKind(attachment) === 'image' ? (
                <img
                  src={`data:${attachmentRules.imageMediaType(attachment)};base64,${attachment.data}`}
                  alt=""
                  className="size-7 rounded object-cover"
                />
              ) : (
                <FileText className="size-4 text-muted-foreground" />
              )}
              <span className="font-mono text-muted-foreground">{`{${labels[index]}}`}</span>
              <span className="max-w-40 truncate">{attachment.name}</span>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="size-6"
                aria-label={t('attachments.remove', { name: attachment.name })}
                onClick={() => draft.remove(index)}
              >
                <X />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {problem && (
        <p role="alert" className="text-xs text-destructive">
          {problem.kind === 'unreadable'
            ? t('attachments.unreadable', { name: problem.name })
            : t(`attachments.${problem.kind}`, problem)}
        </p>
      )}
    </div>
  );
}

/** What a sent message carried, in the transcript. */
export function SentAttachments({ attachments }: { attachments: readonly AttachmentInfo[] }) {
  const { t } = useTranslation();
  const counts = { image: 0, file: 0 };
  const labels = attachments.map((each) => `${each.kind} ${++counts[each.kind]}`);
  return (
    <ul className="mt-2 flex flex-wrap gap-1.5" aria-label={t('attachments.list')}>
      {attachments.map((attachment, index) => (
        <li
          key={`${labels[index]}`}
          className="flex items-center gap-1 rounded border px-1.5 py-0.5 text-xs"
        >
          <span className="font-mono text-muted-foreground">{`{${labels[index]}}`}</span>
          {attachment.name}
        </li>
      ))}
    </ul>
  );
}
