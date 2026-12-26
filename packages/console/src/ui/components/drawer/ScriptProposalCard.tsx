import type { KeptScriptView } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import { Check, FileCode, Globe } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useSnapshot } from '../../app/OfficeHooks';
import { ScriptCode } from '../../pages/rules/KeptScriptCard';
import { Badge } from '../primitives/badge';
import { Button } from '../primitives/button';

/**
 * A script the person working here proposed, in the room where it was made: what it does, what it saves, the tools it
 * uses and its code, with the two ways to keep it. A kept version of a script takes the old script's place, so the card
 * follows that script's scope once the decision is taken, here or in the review or the rules.
 */
export function ScriptProposalCard({
  script,
  decidedHere,
  onKept,
}: {
  script: KeptScriptView;
  decidedHere: boolean;
  onKept: () => void;
}) {
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const snapshot = useSnapshot();
  const [deciding, setDeciding] = useState(false);
  const keptId = script.replaces ?? script.id;
  const kept = script.kept || decidedHere;
  const scope = snapshot.scripts.find((other) => other.id === keptId)?.scope ?? script.scope;

  const keep = async (everyFloor: boolean) => {
    setDeciding(true);
    const [, refused] = await run('scripts.keep', { scriptId: script.id });
    if (refused) {
      setDeciding(false);
      return;
    }
    onKept();
    if (everyFloor) await run('scripts.setScope', { scriptId: keptId, scope: 'global' });
  };

  return (
    <section
      aria-label={t('scripts.proposalIn', { name: script.name })}
      className="flex flex-col gap-1.5 rounded-lg border bg-card px-4 py-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <FileCode aria-hidden className="size-4 text-muted-foreground" />
        <span className="font-mono text-sm font-medium">{script.name}</span>
        <Badge variant="outline" className="font-normal">
          {t('scripts.proposedHere')}
        </Badge>
      </div>
      <p className="text-sm">{script.description}</p>
      {script.saves && (
        <p className="text-xs text-muted-foreground">
          {t('scripts.saves', { saves: script.saves, interpolation: { escapeValue: false } })}
        </p>
      )}
      {script.uses && (
        <p className="font-mono text-xs break-all text-muted-foreground">
          {t('scripts.uses', {
            tools: script.uses.join(', '),
            interpolation: { escapeValue: false },
          })}
        </p>
      )}
      <ScriptCode key={`${keptId}:${script.updatedAt}`} scriptId={script.id} />
      {kept ? (
        <p role="status" className="flex items-center gap-1 text-sm text-success">
          {scope === 'global' ? (
            <Globe aria-hidden className="size-4" />
          ) : (
            <Check aria-hidden className="size-4" />
          )}
          {scope === 'global' ? t('scripts.keptEveryFloor') : t('scripts.keptThisFloor')}
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" disabled={deciding} onClick={() => void keep(false)}>
            <Check aria-hidden />
            {t('scripts.keepThisFloor')}
          </Button>
          <Button size="sm" variant="outline" disabled={deciding} onClick={() => void keep(true)}>
            <Globe aria-hidden />
            {t('scripts.keepEveryFloor')}
          </Button>
        </div>
      )}
    </section>
  );
}
