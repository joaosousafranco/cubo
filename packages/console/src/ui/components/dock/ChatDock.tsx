import type { FloorChatView, FloorView } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import { MessagesSquare, Plus, SendHorizontal, Square, X } from 'lucide-react';
import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';

import { useOfficeState, useSnapshot } from '../../app/OfficeHooks';
import { insertAt } from '../attachments/useAttachments';
import { ContextMeter } from '../drawer/TaskRoomParts';
import { TranscriptEntryView } from '../drawer/TranscriptEntryView';
import { Button } from '../primitives/button';
import { Textarea } from '../primitives/textarea';
import { cn } from '../primitives/utils';
import { MicButton } from '../speech/MicButton';
import { useChatSuggestion } from './ChatSuggestion';
import { chatTabs } from './DockTabs';

/** The tab of a chat not started yet: its first message starts it. */
const DRAFT = 'new';

const startedChat = z.object({ id: z.string() });

/**
 * Where you write to a chat; Enter sends, Shift+Enter starts a new line. While it answers, Stop ends the answer, and a
 * message sent then cuts it short and goes at once.
 */
export function ChatComposer({
  working,
  onSend,
  onStop,
  label,
  note,
  focus = false,
}: {
  working: boolean;
  onSend: (text: string) => Promise<boolean>;
  onStop?: () => void;
  /** What the box asks for, and the line under it; the floor chat's by default. */
  label?: string;
  note?: string;
  /** The box takes the focus when it shows, or when this turns on. */
  focus?: boolean;
}) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const ready = text.trim().length > 0 && !sending;
  const box = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (focus) box.current?.focus();
  }, [focus]);

  const send = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!ready) return;
    setSending(true);
    const sent = await onSend(text);
    setSending(false);
    if (sent) setText('');
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void send();
    }
  };

  return (
    <form onSubmit={send} className="flex flex-col gap-1.5 border-t bg-background p-3">
      <div className="flex items-end gap-2">
        <Textarea
          ref={box}
          aria-label={label ?? t('dock.chat.message')}
          placeholder={label ?? t('dock.chat.message')}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={onKeyDown}
          className="max-h-40 min-h-11 resize-none"
        />
        <MicButton
          onText={(words) => setText(insertAt(text, box.current?.selectionStart, words))}
          disabled={sending}
        />
        {working && onStop && (
          <Button
            type="button"
            size="icon"
            variant="outline"
            aria-label={t('dock.chat.stop')}
            onClick={onStop}
          >
            <Square />
          </Button>
        )}
        <Button
          type="submit"
          size="icon"
          aria-label={working ? t('dock.chat.steer') : t('dock.chat.send')}
          title={working ? t('dock.chat.steerHint') : undefined}
          disabled={!ready}
        >
          <SendHorizontal />
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">{note ?? t('dock.chat.note')}</p>
    </form>
  );
}

function ChatConversation({ chat, focus }: { chat: FloorChatView; focus: boolean }) {
  const { t } = useTranslation();
  const store = useInjection(OfficeStore);
  const { run } = useInjection(OfficeStore);
  const entries = useOfficeState().transcripts[chat.id];
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void store.openTranscript(chat.id);
  }, [store, chat.id]);

  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'end' });
  }, [entries]);

  const send = async (text: string) => {
    const [, failure] = await run('chats.send', { chatId: chat.id, text });
    return !failure;
  };

  return (
    <>
      {chat.usage && (
        <div className="flex border-b px-4 py-1.5 text-xs">
          <ContextMeter usage={chat.usage} compactions={chat.compactions} />
        </div>
      )}
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4" aria-live="polite">
        {entries === undefined ? (
          <p className="text-sm text-muted-foreground">{t('drawer.loading')}</p>
        ) : (
          entries.map((entry) => <TranscriptEntryView key={entry.id} entry={entry} />)
        )}
        {chat.working && (
          <p className="text-xs text-muted-foreground">
            {chat.compacting ? t('room.compacting') : t('dock.chat.thinking')}
          </p>
        )}
        <div ref={end} />
      </div>
      <ChatComposer
        working={chat.working}
        onSend={send}
        onStop={() => void run('chats.stop', { chatId: chat.id })}
        focus={focus}
      />
    </>
  );
}

/**
 * The floor's chats: a place to brainstorm and ask about the floor without starting a task, read-only. One tab per chat,
 * newest first; "+" opens a new one, which starts with its first message. Closing a tab deletes the chat, once you say so.
 */
export function ChatDock({ floor }: { floor: FloorView }) {
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const chats = chatTabs(useSnapshot(), floor.id);
  const [chosen, setChosen] = useState<string>();
  const [confirming, setConfirming] = useState<FloorChatView>();
  const current =
    chosen === DRAFT ? undefined : (chats.find((chat) => chat.id === chosen) ?? chats[0]);
  const { focusRequested, focusTaken } = useChatSuggestion();

  // The message box took the focus asked for (its effect runs first), so the next time the chat shows it does not.
  useEffect(() => {
    if (focusRequested) focusTaken();
  }, [focusRequested, focusTaken]);

  const start = async (text: string) => {
    const [value, failure] = await run('chats.start', { floorId: floor.id, text });
    const started = startedChat.safeParse(value);
    if (failure || !started.success) return false;
    setChosen(started.data.id);
    return true;
  };

  const remove = async (chat: FloorChatView) => {
    setConfirming(undefined);
    const [, failure] = await run('chats.delete', { chatId: chat.id });
    if (!failure && chat.id === current?.id) setChosen(undefined);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-1 border-b px-1.5 py-1">
        <div
          role="tablist"
          aria-label={t('dock.chat.tabs')}
          className="flex min-w-0 flex-1 gap-1 overflow-x-auto"
        >
          {!current && (
            <button
              type="button"
              role="tab"
              aria-selected
              className="shrink-0 rounded-md bg-accent px-2 py-1 text-xs"
            >
              {t('dock.chat.new')}
            </button>
          )}
          {chats.map((chat) => (
            <div
              key={chat.id}
              className={cn(
                'flex shrink-0 items-center rounded-md text-xs hover:bg-accent/60',
                chat.id === current?.id && 'bg-accent',
              )}
            >
              <button
                type="button"
                role="tab"
                aria-selected={chat.id === current?.id}
                title={chat.title}
                onClick={() => setChosen(chat.id)}
                className="flex cursor-pointer items-center gap-1.5 py-1 pl-2"
              >
                {chat.working && (
                  <span
                    role="img"
                    aria-label={t('dock.chat.answering')}
                    className="size-1.5 rounded-full bg-success"
                  />
                )}
                <span className="max-w-40 truncate">{chat.title}</span>
              </button>
              <button
                type="button"
                aria-label={t('dock.chat.delete', { title: chat.title })}
                onClick={() => setConfirming(chat)}
                className="cursor-pointer rounded p-1 opacity-60 hover:opacity-100 [&_svg]:size-3"
              >
                <X />
              </button>
            </div>
          ))}
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t('dock.chat.new')}
          title={t('dock.chat.new')}
          onClick={() => setChosen(DRAFT)}
        >
          <Plus />
        </Button>
      </div>
      {confirming && (
        <div
          role="alertdialog"
          aria-label={t('dock.chat.deleteConfirm', { title: confirming.title })}
          className="flex flex-wrap items-center gap-2 border-b bg-muted/60 px-3 py-2 text-sm"
        >
          <span className="flex-1">
            {t('dock.chat.deleteConfirm', { title: confirming.title })}
          </span>
          <Button size="sm" variant="outline" onClick={() => setConfirming(undefined)}>
            {t('dock.chat.keep')}
          </Button>
          <Button size="sm" variant="destructive" onClick={() => void remove(confirming)}>
            {t('dock.chat.deleteYes')}
          </Button>
        </div>
      )}
      {current ? (
        <ChatConversation key={current.id} chat={current} focus={focusRequested} />
      ) : (
        <>
          <div className="grid flex-1 place-items-center p-6 text-center text-sm text-muted-foreground">
            <div className="flex max-w-sm flex-col items-center gap-3">
              <MessagesSquare className="size-8" />
              <p className="font-medium text-foreground">{t('dock.chat.introTitle')}</p>
              <p>{t('dock.chat.introBody', { floor: floor.name })}</p>
            </div>
          </div>
          <ChatComposer
            key={`draft-${floor.id}`}
            working={false}
            onSend={start}
            focus={focusRequested}
          />
        </>
      )}
    </div>
  );
}
