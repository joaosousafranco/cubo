import { Code } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/primitives/button';

/** The full text of a proposal (an agent type's instructions, a skill's SKILL.md), shown once the person asks for it. */
export function ProposalText({ text }: { text: string }) {
  const { t } = useTranslation();
  const [shown, setShown] = useState(false);
  const panel = useId();

  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        className="self-start"
        aria-expanded={shown}
        aria-controls={panel}
        onClick={() => setShown(!shown)}
      >
        <Code aria-hidden />
        {shown ? t('proposals.hideText') : t('proposals.showText')}
      </Button>
      <div id={panel}>
        {shown && (
          <pre className="max-h-80 overflow-auto rounded-md border bg-muted/50 p-3 text-xs whitespace-pre-wrap">
            <code>{text}</code>
          </pre>
        )}
      </div>
    </>
  );
}
