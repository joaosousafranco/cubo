import { type RefObject, useImperativeHandle, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { Decided } from './ToolProposalCard';

/** Says a decision on a tool and takes focus there: what a list does when the card that made it leaves the list. */
export type DecidedSay = { readonly say: (tool: string, state: Said) => void };

/**
 * What a list says of a card that leaves it: a decision, an approval, since the bell lists only what waits for you, or the
 * removal of a replaced proposal.
 */
export type Said = Decided | 'approved' | 'cleared';

/**
 * A live region that is always there, unseen until a decision is made. A list holds one, outside its cards, so the words
 * stay when the card goes.
 */
export function DecidedNote({
  ref,
  className,
}: {
  ref: RefObject<DecidedSay | null>;
  className?: string;
}) {
  const { t } = useTranslation();
  const [said, setSaid] = useState<{ tool: string; state: Said } | undefined>(undefined);
  const note = useRef<HTMLParagraphElement>(null);
  useImperativeHandle(
    ref,
    () => ({
      say: (tool, state) => {
        setSaid({ tool, state });
        note.current?.focus();
      },
    }),
    [],
  );
  return (
    <p
      ref={note}
      // A live region without the `status` role, which the list's offer of a rule already has.
      aria-live="polite"
      aria-atomic="true"
      tabIndex={-1}
      className={said ? `rounded-sm text-sm ${className ?? ''}` : 'sr-only'}
    >
      {said && t(`toolProposals.decided.${said.state}`, { tool: said.tool })}
    </p>
  );
}
