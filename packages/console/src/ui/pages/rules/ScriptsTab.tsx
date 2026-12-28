import type { FloorView } from '@cubo/contract/contract/OfficeSnapshot';
import { MAX_LISTED_SCRIPTS } from '@cubo/contract/kernel/KeptScripts';
import { useInjection } from '@jsfsi-core/ts-react';
import { FileCode } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Attention } from '../../../domain/models/Attention';
import { useSnapshot } from '../../app/OfficeHooks';
import { DecidedNote, type DecidedSay } from '../../components/drawer/DecidedNote';
import { ToolProposalCard } from '../../components/drawer/ToolProposalCard';
import { Segmented, SegmentedItem } from '../../components/primitives/segmented';
import { DeclinedTools } from './DeclinedTools';
import { KeptScriptCard } from './KeptScriptCard';
import { ToolsView } from './ToolsView';

const VIEWS = ['proposals', 'kept', 'tools'] as const;

type View = (typeof VIEWS)[number];

const isView = (value: string): value is View => VIEWS.some((view) => view === value);

/**
 * The scripts a floor keeps and the tools they run with, in three views: the proposals waiting for you, the kept scripts its
 * tasks see (its own and those of every floor), and the tools this computer has. Every new task on the floor starts with the
 * list of kept scripts and the tools. It opens on the proposals while any waits or installs, else on the kept scripts, and stays on the view it opened on.
 */
export function ScriptsTab({ floor }: { floor: FloorView }) {
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const attention = useInjection(Attention);
  const proposals = snapshot.scripts.filter(
    (script) => !script.kept && script.floorId === floor.id,
  );
  const toolsWaiting = snapshot.toolProposals.filter(
    (proposal) => proposal.floorId === floor.id && attention.waitingTool(proposal),
  );
  // Those that wait for you, and those whose install was approved, so it can be followed and tried again here.
  const toolCards = snapshot.toolProposals.filter(
    (proposal) =>
      proposal.floorId === floor.id &&
      (attention.waitingTool(proposal) ||
        (proposal.install !== undefined && !['skipped', 'declined'].includes(proposal.state))),
  );
  const underWay = toolCards.some(({ state }) => ['approved', 'installing'].includes(state));
  const declinedTools = snapshot.toolProposals.filter(
    (proposal) => proposal.floorId === floor.id && proposal.state === 'declined',
  );
  const waiting = proposals.length + toolsWaiting.length;
  const kept = snapshot.scripts.filter(
    (script) => script.kept && (script.scope === 'global' || script.floorId === floor.id),
  );

  // The view it opened on stays, so an install followed here does not leave the screen when it ends.
  const [view, setView] = useState<View>(() => (waiting > 0 || underWay ? 'proposals' : 'kept'));
  const listed = kept.filter((script) => !script.missing).length;
  const decided = useRef<DecidedSay>(null);

  return (
    <div className="flex flex-col gap-4">
      <Segmented
        type="single"
        aria-label={t('tools.views')}
        value={view}
        onValueChange={(value) => isView(value) && setView(value)}
        className="self-start"
      >
        <SegmentedItem value="proposals">
          {t('tools.viewProposals')}
          {waiting > 0 && (
            <span className="rounded-full bg-warning/30 px-1.5 tabular-nums">{waiting}</span>
          )}
        </SegmentedItem>
        <SegmentedItem value="kept">{t('tools.viewKept')}</SegmentedItem>
        <SegmentedItem value="tools">{t('tools.viewTools')}</SegmentedItem>
      </Segmented>
      <DecidedNote ref={decided} />
      {view === 'tools' && <ToolsView />}
      {view === 'proposals' && (
        <>
          {proposals.length === 0 && toolCards.length === 0 && (
            <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
              {t('scripts.noProposals')}
            </p>
          )}
          {proposals.length > 0 && (
            <section aria-label={t('scripts.proposals')} className="flex flex-col gap-2">
              <h2 className="text-sm font-medium">{t('scripts.proposals')}</h2>
              <ul className="flex flex-col gap-2">
                {proposals.map((script) => (
                  <KeptScriptCard key={script.id} script={script} />
                ))}
              </ul>
            </section>
          )}
          {toolCards.map((proposal) => (
            <ToolProposalCard
              key={proposal.id}
              proposal={proposal}
              onDecided={(state) => decided.current?.say(proposal.tool, state)}
              onCleared={() => decided.current?.say(proposal.tool, 'cleared')}
            />
          ))}
          {declinedTools.length > 0 && <DeclinedTools declined={declinedTools} />}
        </>
      )}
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
