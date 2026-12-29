import type { FloorView } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';

import { Attention } from '../../../domain/models/Attention';
import { SentenceRules } from '../../../domain/models/SentenceRules';
import { useSnapshot } from '../../app/OfficeHooks';
import { Segmented, SegmentedItem } from '../../components/primitives/segmented';
import { ActingTab } from './ActingTab';
import { AutonomyTab } from './AutonomyTab';
import { NotebookTab } from './NotebookTab';
import { RulesTab } from './RulesTab';
import { ScriptsTab } from './ScriptsTab';
import { SpecTab } from './SpecTab';

const TABS = ['rules', 'autonomy', 'acting', 'notebook', 'spec', 'scripts'] as const;

type Tab = (typeof TABS)[number];

const isTab = (value: string | null): value is Tab => TABS.some((tab) => tab === value);

/** How work must be done on a floor: its rules, its autonomy dial, what was done as you, its notebook, its spec and its scripts. */
export function RulesSection({ floor }: { floor: FloorView }) {
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const attention = useInjection(Attention);
  const sentences = useInjection(SentenceRules);
  const [params, setParams] = useSearchParams();
  const asked = params.get('rules');
  const tab: Tab = isTab(asked) ? asked : 'rules';
  const suggested = snapshot.rules.filter(
    (rule) =>
      sentences.waits(snapshot, rule) && (rule.floorId === undefined || rule.floorId === floor.id),
  ).length;
  const proposals = snapshot.notebook.filter(
    (entry) => entry.floorId === floor.id && !entry.kept,
  ).length;
  const specProposals = snapshot.spec.filter(
    (capability) => capability.floorId === floor.id && !capability.kept,
  ).length;
  // What the Scripts & tools tab has waiting: scripts to keep, and tools to decide on.
  const scriptProposals =
    snapshot.scripts.filter((script) => script.floorId === floor.id && !script.kept).length +
    snapshot.toolProposals.filter(
      (proposal) => proposal.floorId === floor.id && attention.waitingTool(proposal),
    ).length;
  const acts = snapshot.acting.filter((act) => act.floorId === floor.id).length;
  const choose = (value: string) => {
    if (!isTab(value)) return;
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (value === 'rules') next.delete('rules');
      else next.set('rules', value);
      return next;
    });
  };

  return (
    <div className="flex flex-col gap-5">
      <Segmented
        type="single"
        aria-label={t('rules.tabs')}
        value={tab}
        onValueChange={choose}
        className="self-start"
      >
        <SegmentedItem value="rules">
          {t('rules.tabRules')}
          {suggested > 0 && (
            <span className="rounded-full bg-warning/30 px-1.5 tabular-nums">{suggested}</span>
          )}
        </SegmentedItem>
        <SegmentedItem value="autonomy">{t('rules.tabAutonomy')}</SegmentedItem>
        <SegmentedItem value="acting">
          {t('rules.tabActing')}
          {acts > 0 && <span className="tabular-nums text-muted-foreground">{acts}</span>}
        </SegmentedItem>
        <SegmentedItem value="notebook">
          {t('rules.tabNotebook')}
          {proposals > 0 && (
            <span className="rounded-full bg-warning/30 px-1.5 tabular-nums">{proposals}</span>
          )}
        </SegmentedItem>
        <SegmentedItem value="spec">
          {t('rules.tabSpec')}
          {specProposals > 0 && (
            <span className="rounded-full bg-warning/30 px-1.5 tabular-nums">{specProposals}</span>
          )}
        </SegmentedItem>
        <SegmentedItem value="scripts">
          {t('rules.tabScripts')}
          {scriptProposals > 0 && (
            <span className="rounded-full bg-warning/30 px-1.5 tabular-nums">
              {scriptProposals}
            </span>
          )}
        </SegmentedItem>
      </Segmented>
      {tab === 'rules' && <RulesTab floor={floor} />}
      {tab === 'autonomy' && <AutonomyTab floor={floor} />}
      {tab === 'acting' && <ActingTab floor={floor} />}
      {tab === 'notebook' && <NotebookTab floor={floor} />}
      {tab === 'spec' && <SpecTab floor={floor} />}
      {tab === 'scripts' && <ScriptsTab key={floor.id} floor={floor} />}
    </div>
  );
}
