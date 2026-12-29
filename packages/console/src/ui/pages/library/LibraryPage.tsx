import { useInjection } from '@jsfsi-core/ts-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';

import { SentenceRules } from '../../../domain/models/SentenceRules';
import { useSnapshot } from '../../app/OfficeHooks';
import { useCurrentFloor } from '../../app/useCurrentFloor';
import { LazyPart } from '../../components/LazyPart';
import { LazySource } from '../../components/LazySource';
import { Segmented, SegmentedItem } from '../../components/primitives/segmented';
import { AgentTypesActions, AgentTypesTab } from '../catalog/AgentTypesTab';
import { SkillsActions, SkillsTab } from '../catalog/SkillsTab';
import { PageHeader } from '../PageHeader';
import { type AppAdding, AppsActions, AppsTab } from './AppsTab';
import { ConnectionsActions, ConnectionsTab } from './ConnectionsTab';
import { PlaybooksActions, PlaybooksTab } from './PlaybooksTab';

// The rules of a floor, with its spec, notebook, scripts and tool proposals, load when the section is opened.
const RULES = new LazySource(async () => (await import('../rules/RulesSection')).RulesSection);

const TABS = ['playbooks', 'connections', 'apps', 'agentTypes', 'skills', 'rules'] as const;

type Tab = (typeof TABS)[number];

/** Each tab's header texts. */
const HEADS = {
  playbooks: { subtitle: 'playbooks.subtitle', about: 'playbooks.about' },
  connections: { subtitle: 'connections.subtitle', about: 'connections.about' },
  apps: { subtitle: 'apps.subtitle', about: 'apps.about' },
  agentTypes: { subtitle: 'agentTypes.subtitle', about: 'agentTypes.about' },
  skills: { subtitle: 'skills.subtitle', about: 'skills.about' },
  rules: { subtitle: 'rules.hint', about: 'rules.about' },
} as const;

const isTab = (value: string | null): value is Tab => TABS.some((tab) => tab === value);

/**
 * The office library: the playbooks tasks follow, the connections (MCP servers and APIs) they reach through the office,
 * the apps installed on the floors, the agent types it can hire, the skills those types give their people, and the rules
 * of the floor shown.
 */
export function LibraryPage() {
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const floor = useCurrentFloor();
  const sentences = useInjection(SentenceRules);
  const [params, setParams] = useSearchParams();
  const [adding, setAdding] = useState<AppAdding>(false);
  const asked = params.get('tab');
  const tab: Tab = isTab(asked) ? asked : 'playbooks';
  const suggested = floor
    ? snapshot.rules.filter(
        (rule) =>
          sentences.waits(snapshot, rule) &&
          (rule.floorId === undefined || rule.floorId === floor.id),
      ).length
    : 0;
  const choose = (value: string) => {
    if (!isTab(value)) return;
    setAdding(false);
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (value === 'playbooks') next.delete('tab');
      else next.set('tab', value);
      return next;
    });
  };

  const subtitle =
    tab === 'agentTypes' && floor
      ? t('agentTypes.onFloor', { floor: floor.name })
      : tab === 'skills' && floor
        ? t('skills.onFloor', { floor: floor.name })
        : t(HEADS[tab].subtitle);
  const actions =
    tab === 'connections' ? (
      <ConnectionsActions adding={adding !== false} onAdd={() => setAdding('agent')} />
    ) : tab === 'apps' ? (
      <AppsActions adding={adding} onAdd={setAdding} />
    ) : tab === 'playbooks' ? (
      <PlaybooksActions adding={adding !== false} onAdd={() => setAdding('agent')} />
    ) : tab === 'agentTypes' ? (
      <AgentTypesActions />
    ) : tab === 'skills' ? (
      <SkillsActions adding={adding !== false} onAdd={() => setAdding('agent')} />
    ) : undefined;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <PageHeader
        title={t('library.title')}
        subtitle={subtitle}
        about={t(HEADS[tab].about)}
        actions={actions}
      />
      <div className="flex w-full flex-col gap-3 p-4 sm:p-6">
        <Segmented
          type="single"
          aria-label={t('library.tabs')}
          value={tab}
          onValueChange={choose}
          className="mb-2 self-start"
        >
          <SegmentedItem value="playbooks">{t('library.tabPlaybooks')}</SegmentedItem>
          <SegmentedItem value="connections">{t('library.tabConnections')}</SegmentedItem>
          <SegmentedItem value="apps">{t('library.tabApps')}</SegmentedItem>
          <SegmentedItem value="agentTypes">{t('library.tabAgentTypes')}</SegmentedItem>
          <SegmentedItem value="skills">{t('library.tabSkills')}</SegmentedItem>
          <SegmentedItem value="rules">
            {t('library.tabRules')}
            {suggested > 0 && (
              <span className="rounded-full bg-warning/30 px-1.5 tabular-nums">{suggested}</span>
            )}
          </SegmentedItem>
        </Segmented>
        {tab === 'playbooks' && (
          <PlaybooksTab adding={adding !== false} onAdded={() => setAdding(false)} />
        )}
        {tab === 'connections' && (
          <ConnectionsTab adding={adding !== false} onAdded={() => setAdding(false)} />
        )}
        {tab === 'apps' && <AppsTab adding={adding} onAdded={() => setAdding(false)} />}
        {tab === 'agentTypes' && <AgentTypesTab />}
        {tab === 'skills' && (
          <SkillsTab adding={adding !== false} onAdded={() => setAdding(false)} />
        )}
        {tab === 'rules' &&
          (floor ? (
            <LazyPart source={RULES} props={{ floor }} />
          ) : (
            <p className="text-sm text-muted-foreground">{t('rules.noFloor')}</p>
          ))}
      </div>
    </div>
  );
}
