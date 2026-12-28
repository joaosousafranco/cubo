import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { singlePress } from '../drawer/singlePress';
import { Button } from '../primitives/button';

type Waiting = {
  readonly scope: string;
  readonly allow: () => void;
  readonly from: HTMLElement;
};

/**
 * The second confirmation of an answer that allows: what asked for it, with Cancel in focus. It belongs to the cards
 * named by `scope`, and is gone once others take their place.
 */
export function useAllowConfirmation(scope: string) {
  const [waiting, setWaiting] = useState<Waiting>();
  const shown = waiting?.scope === scope ? waiting : undefined;
  return {
    /** Holds `allow` back until it is confirmed; Cancel gives the focus back to `from`. */
    confirmFirst: (allow: () => void, from: HTMLElement) => setWaiting({ scope, allow, from }),
    confirmation: shown && (
      <ConfirmAllow
        onCancel={() => {
          setWaiting(undefined);
          shown.from.focus();
        }}
        onConfirm={() => {
          setWaiting(undefined);
          shown.allow();
        }}
      />
    ),
  };
}

function ConfirmAllow({ onCancel, onConfirm }: { onCancel: () => void; onConfirm: () => void }) {
  const { t } = useTranslation();
  const question = useId();
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => cancel.current?.focus(), []);
  return (
    <div
      role="alertdialog"
      aria-labelledby={question}
      className="flex flex-col gap-2 rounded-md border-2 border-warning bg-background p-2 text-sm"
    >
      <p id={question} className="font-medium">
        {t('ruleReview.confirm.question')}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button ref={cancel} size="sm" aria-describedby={question} {...singlePress(onCancel)}>
          {t('ruleReview.confirm.cancel')}
        </Button>
        <Button size="sm" variant="outline" {...singlePress(onConfirm)}>
          {t('ruleReview.confirm.allow')}
        </Button>
      </div>
    </div>
  );
}
