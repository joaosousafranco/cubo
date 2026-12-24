import type { DocsCopy } from './DocsCopy';

/** A docs text: its words, with each button or heading of the screen set apart as a chip. */
export function DocsText({ copy, text }: { copy: DocsCopy; text: string }) {
  return (
    <>
      {copy.parts(text).map((part, index) =>
        'chip' in part ? (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: the parts of a fixed text never reorder
            key={index}
            className="mx-0.5 inline-block rounded-md border bg-muted px-1.5 py-0.5 align-baseline text-[0.8125rem] font-medium text-foreground"
          >
            {part.chip}
          </span>
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: the parts of a fixed text never reorder
          <span key={index}>{part.text}</span>
        ),
      )}
    </>
  );
}
