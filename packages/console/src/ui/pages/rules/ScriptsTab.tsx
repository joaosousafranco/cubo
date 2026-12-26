import type { FloorView } from '@cubo/contract/contract/OfficeSnapshot';
import { MAX_LISTED_SCRIPTS } from '@cubo/contract/kernel/KeptScripts';
import { FileCode } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSnapshot } from '../../app/OfficeHooks';
import { Segmented, SegmentedItem } from '../../components/primitives/segmented';
import { KeptScriptCard } from './KeptScriptCard';
import { ToolsView } from './ToolsView';

const VIEWS = ['proposals', 'kept', 'tools'] as const;

type View = (typeof VIEWS)[number];

const isView = (value: string): value is View => VIEWS.some((view) => view === value);

/**
 * The scripts a floor keeps and the tools they run with, in three views: the proposals waiting for you, the kept scripts its
 * tasks see (its own and those of every floor), and the tools this computer has. Every new task on the floor starts with the
 * list of kept scripts and the tools. It opens on the proposals while any waits, else on the kept scripts.
 */
export function ScriptsTab({ floor }: { floor: FloorView }) {
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const proposals = snapshot.scripts.filter(
    (script) => !script.kept && script.floorId === floor.id,
  );
  const kept = snapshot.scripts.filter(
    (script) => script.kept && (script.scope === 'global' || script.floorId === floor.id),
  );

  const [chosen, setChosen] = useState<View | undefined>(undefined);
  const view = chosen ?? (proposals.length > 0 ? 'proposals' : 'kept');
  const listed = kept.filter((script) => !script.missing).length;

  return (
    <div className="flex flex-col gap-4">
      <Segmented
        type="single"
        aria-label={t('tools.views')}
        value={view}
        onValueChange={(value) => isView(value) && setChosen(value)}
        className="self-start"
      >
        <SegmentedItem value="proposals">
          {t('tools.viewProposals')}
          {proposals.length > 0 && (
            <span className="rounded-full bg-warning/30 px-1.5 tabular-nums">
              {proposals.length}
            </span>
          )}
        </SegmentedItem>
        <SegmentedItem value="kept">{t('tools.viewKept')}</SegmentedItem>
        <SegmentedItem value="tools">{t('tools.viewTools')}</SegmentedItem>
      </Segmented>
      {view === 'tools' && <ToolsView />}
      {view === 'proposals' &&
        (proposals.length === 0 ? (
          <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
            {t('scripts.noProposals')}
          </p>
        ) : (
          <section aria-label={t('scripts.proposals')} className="flex flex-col gap-2">
            <h2 className="text-sm font-medium">{t('scripts.proposals')}</h2>
            <ul className="flex flex-col gap-2">
              {proposals.map((script) => (
                <KeptScriptCard key={script.id} script={script} />
              ))}
            </ul>
          </section>
        ))}
      {view === 'kept' && (
        <>
          <p className="text-sm text-muted-foreground">{t('scripts.hint')}</p>
          {listed > MAX_LISTED_SCRIPTS && (
            <p className="rounded-lg border border-warning/50 bg-warning/10 px-3 py-2 text-sm">
              {t('scripts.leftOut', {
                max: MAX_LISTED_SCRIPTS,
                count: listed - MAX_LISTED_SCRIPTS,
              })}
            </p>
          )}
          {kept.length === 0 ? (
            <p className="flex items-center justify-center gap-2 rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
              <FileCode aria-hidden className="size-4" />
              {t('scripts.none')}
            </p>
          ) : (
            <section aria-label={t('scripts.kept')} className="flex flex-col gap-2">
              <h2 className="text-sm font-medium">{t('scripts.kept')}</h2>
              <ul className="flex flex-col gap-2">
                {kept.map((script) => (
                  <KeptScriptCard key={script.id} script={script} floorId={floor.id} />
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}
