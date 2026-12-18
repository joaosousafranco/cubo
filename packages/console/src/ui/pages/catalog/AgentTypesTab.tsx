import { useInjection } from '@jsfsi-core/ts-react';
import { Copy, FileText, Pencil, Plus, Sparkles, Trash2, WandSparkles } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useSnapshot } from '../../app/OfficeHooks';
import { useCurrentFloor } from '../../app/useCurrentFloor';
import { useDialogs } from '../../components/dialogs/DialogsContext';
import { TypeHarness } from '../../components/harness/TypeHarness';
import { IconButton } from '../../components/IconButton';
import { InlineCode } from '../../components/InlineCode';
import { Badge } from '../../components/primitives/badge';
import { Button } from '../../components/primitives/button';
import { Card, CardDescription, CardTitle } from '../../components/primitives/card';
import { Input } from '../../components/primitives/input';
import { Label } from '../../components/primitives/label';
import { NativeSelect } from '../../components/primitives/select';
import { WorkshopsList } from '../../components/workshops/WorkshopsList';
import { RegistryBadge } from '../library/RegistryBadge';
import { FolderAgentTypes } from './FolderAgentTypes';
import { TrackRecordPanel } from './TrackRecordPanel';

export const TYPES_PER_PAGE = 10;

/** The library's agent-type actions: write one with an agent, write one from an AGENT.md, or add one by hand. */
export function AgentTypesActions() {
  const { t } = useTranslation();
  const { openDialog } = useDialogs();
  return (
    <>
      <Button
        variant="outline"
        onClick={() => openDialog({ kind: 'workshop', workshopKind: 'agentType' })}
      >
        <Sparkles />
        {t('workshops.write')}
      </Button>
      <Button variant="outline" onClick={() => openDialog({ kind: 'manifest' })}>
        <FileText />
        {t('agentTypes.manifest.write')}
      </Button>
      <Button onClick={() => openDialog({ kind: 'agentType' })}>
        <Plus />
        {t('agentTypes.create')}
      </Button>
    </>
  );
}

/**
 * The library's agent types: the roles the office can hire, each pairing instructions with a harness. On a floor it
 * shows that floor's library — the built-in types it kept, the office's and its own — and its folder's types.
 */
export function AgentTypesTab() {
  const selectors = useInjection(OfficeSelectors);
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const { run: command } = useInjection(OfficeStore);
  const { openDialog } = useDialogs();
  const [filter, setFilter] = useState('');
  const [page, setPage] = useState(0);
  const [recordFloorId, setRecordFloorId] = useState('');
  const recordFloor = selectors.floorById(snapshot, recordFloorId);
  const floor = useCurrentFloor();
  const listed = selectors.listedTypes(snapshot, floor?.id);
  const wanted = filter.trim().toLowerCase();
  const matching = listed.filter(
    (type) =>
      !wanted ||
      [type.title, type.description, ...(type.skills ?? [])]
        .join(' ')
        .toLowerCase()
        .includes(wanted),
  );
  const pages = Math.max(1, Math.ceil(matching.length / TYPES_PER_PAGE));
  const current = Math.min(page, pages - 1);
  const shown = matching.slice(current * TYPES_PER_PAGE, (current + 1) * TYPES_PER_PAGE);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Label htmlFor="record-scope" className="text-sm">
          {t('trackRecord.scope')}
        </Label>
        <NativeSelect
          id="record-scope"
          value={recordFloorId}
          onChange={(event) => setRecordFloorId(event.target.value)}
          className="w-auto"
        >
          <option value="">{t('trackRecord.office')}</option>
          {snapshot.floors.map((floor) => (
            <option key={floor.id} value={floor.id}>
              {floor.name}
            </option>
          ))}
        </NativeSelect>
      </div>
      {listed.length > TYPES_PER_PAGE && (
        <Input
          type="search"
          aria-label={t('agentTypes.filter')}
          placeholder={t('agentTypes.filter')}
          value={filter}
          onChange={(event) => {
            setFilter(event.target.value);
            setPage(0);
          }}
        />
      )}
      {matching.length === 0 && (
        <p className="text-sm text-muted-foreground">{t('agentTypes.noMatch')}</p>
      )}
      <div className="empty:hidden">
        <WorkshopsList kind="agentType" />
      </div>
      <div className="grid auto-rows-min grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {shown.map((agentType) => (
          <Card key={agentType.id} aria-label={agentType.title}>
            <div className="flex items-start justify-between gap-2">
              <CardTitle>{agentType.title}</CardTitle>
              {agentType.builtIn && <Badge variant="secondary">{t('agentTypes.builtIn')}</Badge>}
              {agentType.floorId && <Badge variant="outline">{t('agentTypes.floorOnly')}</Badge>}
              {agentType.registry && <RegistryBadge registry={agentType.registry} />}
            </div>
            <CardDescription>
              <InlineCode text={agentType.description} />
            </CardDescription>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
              <dt className="text-muted-foreground">{t('agentTypes.harness')}</dt>
              <dd>
                <TypeHarness type={agentType} />
              </dd>
              <dt className="text-muted-foreground">{t('agentTypes.defaultRunMode')}</dt>
              <dd>{t(`runMode.${agentType.defaultRunMode}`)}</dd>
            </dl>
            <TrackRecordPanel type={agentType} floor={recordFloor} />
            <div className="mt-auto flex items-center gap-2">
              {!agentType.registry && (
                <IconButton
                  label={t('agentTypes.edit')}
                  onClick={() => openDialog({ kind: 'agentType', agentTypeId: agentType.id })}
                >
                  <Pencil aria-hidden />
                </IconButton>
              )}
              <IconButton
                label={t('agentTypes.manifest.open')}
                onClick={() => openDialog({ kind: 'manifest', agentTypeId: agentType.id })}
              >
                <FileText aria-hidden />
              </IconButton>
              {!agentType.registry && (
                <IconButton
                  label={t('workshops.changeWith', { name: agentType.title })}
                  onClick={() =>
                    openDialog({
                      kind: 'workshop',
                      workshopKind: 'agentType',
                      targetId: agentType.id,
                    })
                  }
                >
                  <WandSparkles aria-hidden />
                </IconButton>
              )}
              {floor && snapshot.floors.length > 1 && (
                <IconButton
                  label={t('agentTypes.copy')}
                  onClick={() =>
                    openDialog({
                      kind: 'copyAgentType',
                      agentTypeId: agentType.id,
                      fromFloorId: floor.id,
                    })
                  }
                >
                  <Copy aria-hidden />
                </IconButton>
              )}
              {agentType.registry ? (
                <span className="text-xs text-muted-foreground">{t('library.readOnly')}</span>
              ) : (
                <IconButton
                  label={
                    floor
                      ? t('agentTypes.removeFromFloor', { floor: floor.name })
                      : t('agentTypes.remove')
                  }
                  onClick={() =>
                    command('agentTypes.remove', {
                      agentTypeId: agentType.id,
                      ...(floor ? { floorId: floor.id } : {}),
                    })
                  }
                >
                  <Trash2 aria-hidden />
                </IconButton>
              )}
            </div>
          </Card>
        ))}
      </div>
      {floor && <FolderAgentTypes floor={floor} />}
      {pages > 1 && (
        <nav
          aria-label={t('agentTypes.title')}
          className="flex items-center justify-center gap-3 text-sm"
        >
          <Button
            size="sm"
            variant="outline"
            disabled={current === 0}
            onClick={() => setPage(current - 1)}
          >
            {t('library.previous')}
          </Button>
          <span>{t('library.page', { page: current + 1, pages })}</span>
          <Button
            size="sm"
            variant="outline"
            disabled={current >= pages - 1}
            onClick={() => setPage(current + 1)}
          >
            {t('library.next')}
          </Button>
        </nav>
      )}
    </div>
  );
}
