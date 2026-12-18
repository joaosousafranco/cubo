import { Fragment } from 'react';

const CODE = /(`[^`\n]+`)/;

/** A one-line description as its author wrote it: words in backticks show as code, not with their backticks. */
export function InlineCode({ text }: { text: string }) {
  let at = 0;
  return text.split(CODE).map((part) => {
    const key = at;
    at += part.length;
    return CODE.test(part) ? (
      <code
        key={key}
        className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em] text-foreground"
      >
        {part.slice(1, -1)}
      </code>
    ) : (
      <Fragment key={key}>{part}</Fragment>
    );
  });
}
