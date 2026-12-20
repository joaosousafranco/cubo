import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';

import { useSnapshot } from '../../app/OfficeHooks';
import { useCurrentFloor } from '../../app/useCurrentFloor';
import { Button } from '../../components/primitives/button';
import { Segmented, SegmentedItem } from '../../components/primitives/segmented';
import { AgentTypesActions, AgentTypesTab } from '../catalog/AgentTypesTab';
import { SkillsActions, SkillsTab } from '../catalog/SkillsTab';
import { PageHeader } from '../PageHeader';
import { RulesSection } from '../rules/RulesSection';
import { AppsTab } from './AppsTab';
import { ConnectionsTab } from './ConnectionsTab';
import { PlaybooksActions, PlaybooksTab } from './PlaybooksTab';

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

/** The tabs whose header adds one thing with the button, and the key for that button. */
const ADD = {
  connections: 'connections.add',
  apps: 'apps.add',
} as const;

type AddTab = keyof typeof ADD;

const isAddTab = (tab: Tab): tab is AddTab => tab in ADD;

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
  const [params, setParams] = useSearchParams();
  const [adding, setAdding] = useState(false);
  const asked = params.get('tab');
  const tab: Tab = isTab(asked) ? asked : 'playbooks';
  const suggested = floor
    ? snapshot.rules.filter(
        (rule) => rule.suggested && (rule.floorId === undefined || rule.floorId === floor.id),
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
  const actions = isAddTab(tab) ? (
    <Button onClick={() => setAdding(true)} disabled={adding}>
      <Plus />
      {t(ADD[tab])}
    </Button>
  ) : tab === 'playbooks' ? (
    <PlaybooksActions adding={adding} onAdd={() => setAdding(true)} />
  ) : tab === 'agentTypes' ? (
    <AgentTypesActions />
  ) : tab === 'skills' ? (
    <SkillsActions adding={adding} onAdd={() => setAdding(true)} />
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
        {tab === 'playbooks' && <PlaybooksTab adding={adding} onAdded={() => setAdding(false)} />}
        {tab === 'connections' && (
          <ConnectionsTab adding={adding} onAdded={() => setAdding(false)} />
        )}
        {tab === 'apps' && <AppsTab adding={adding} onAdded={() => setAdding(false)} />}
        {tab === 'agentTypes' && <AgentTypesTab />}
        {tab === 'skills' && <SkillsTab adding={adding} onAdded={() => setAdding(false)} />}
        {tab === 'rules' &&
          (floor ? (
            <RulesSection floor={floor} />
          ) : (
            <p className="text-sm text-muted-foreground">{t('rules.noFloor')}</p>
          ))}
      </div>
    </div>
  );
}
