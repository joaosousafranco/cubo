import {
  type Attachment,
  type AttachmentProblem,
  Attachments,
} from '@cubo/contract/kernel/Attachments';
import { useInjection } from '@jsfsi-core/ts-react';
import { type ClipboardEvent, type DragEvent, type RefObject, useCallback, useState } from 'react';

/** A file's content as base64, or nothing when the browser cannot read it. */
export function readFile(file: File): Promise<Attachment | undefined> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result);
      resolve({
        name: file.name || 'pasted',
        mediaType: file.type,
        data: url.slice(url.indexOf(',') + 1),
      });
    };
    reader.onerror = () => resolve(undefined);
    reader.readAsDataURL(file);
  });
}

/** The text with `insertion` where the cursor was, or at the end. */
export function insertAt(text: string, position: number | undefined, insertion: string): string {
  const at = position ?? text.length;
  const before = text.slice(0, at);
  const after = text.slice(at);
  const lead = before && !/\s$/.test(before) ? ' ' : '';
  const trail = after && !/^\s/.test(after) ? ' ' : '';
  return `${before}${lead}${insertion}${trail}${after}`;
}

export type AttachmentDraft = {
  readonly attachments: readonly Attachment[];
  readonly problem:
    | AttachmentProblem
    | { readonly kind: 'unreadable'; readonly name: string }
    | undefined;
  /** Adds files, putting their labels in the text at the cursor. */
  add(files: readonly File[]): Promise<void>;
  remove(index: number): void;
  clear(): void;
  onPaste(event: ClipboardEvent): void;
  onDrop(event: DragEvent): void;
  onDragOver(event: DragEvent): void;
};

/**
 * The attachments of a message being written: Attach, paste or drop puts `{image 1}` or `{file 1}` in the text at the cursor;
 * removing one takes its label out and renumbers the rest. Files over the limits are refused at once, with the reason.
 */
export function useAttachments(
  text: string,
  setText: (text: string) => void,
  box: RefObject<HTMLTextAreaElement | null>,
): AttachmentDraft {
  const attachmentRules = useInjection(Attachments);
  const [attachments, setAttachments] = useState<readonly Attachment[]>([]);
  const [problem, setProblem] = useState<AttachmentDraft['problem']>();

  const add = useCallback(
    async (files: readonly File[]) => {
      if (files.length === 0) return;
      const read = await Promise.all(files.map((file) => readFile(file)));
      const unreadable = files.find((_file, index) => !read[index]);
      if (unreadable) {
        setProblem({ kind: 'unreadable', name: unreadable.name });
        return;
      }
      const next = [...attachments, ...read.filter((each) => each !== undefined)];
      const tooMuch = attachmentRules.attachmentProblem(next);
      setProblem(tooMuch);
      if (tooMuch) return;
      const labels = attachmentRules.attachmentLabels(next).slice(attachments.length);
      setAttachments(next);
      setText(
        insertAt(text, box.current?.selectionStart, labels.map((label) => `{${label}}`).join(' ')),
      );
    },
    [attachmentRules, attachments, text, setText, box],
  );

  const remove = useCallback(
    (index: number) => {
      setText(attachmentRules.withoutAttachment(text, attachments, index));
      setAttachments(attachments.filter((_each, at) => at !== index));
      setProblem(undefined);
    },
    [attachmentRules, attachments, text, setText],
  );

  const clear = useCallback(() => {
    setAttachments([]);
    setProblem(undefined);
  }, []);

  const onPaste = useCallback(
    (event: ClipboardEvent) => {
      const files = [...event.clipboardData.files];
      if (files.length === 0) return;
      event.preventDefault();
      void add(files);
    },
    [add],
  );

  const onDrop = useCallback(
    (event: DragEvent) => {
      const files = [...event.dataTransfer.files];
      if (files.length === 0) return;
      event.preventDefault();
      void add(files);
    },
    [add],
  );

  const onDragOver = useCallback((event: DragEvent) => {
    if ([...event.dataTransfer.types].includes('Files')) event.preventDefault();
  }, []);

  return { attachments, problem, add, remove, clear, onPaste, onDrop, onDragOver };
}
