import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { AgentTypeView } from '#shared/contract/OfficeSnapshot';
import { manifestOf } from '#shared/kernel/AgentManifest';
import { officeToolsOf } from '#shared/kernel/OfficeTools';

import { agentTypeById } from '../../domain/models/Selectors';
import { useCommand, useSnapshot } from '../app/OfficeHooks';
import { useCurrentFloor } from '../app/useCurrentFloor';
import { TypeHarness } from '../components/harness/TypeHarness';
import { Markdown } from '../components/Markdown';
import { Badge } from '../components/primitives/badge';
import { Segmented, SegmentedItem } from '../components/primitives/segmented';
import { Textarea } from '../components/primitives/textarea';
import { FormDialog } from './FormDialog';

type View = 'preview' | 'source' | 'edit';

const isView = (value: string): value is View => value === 'preview' || value === 'source' || value === 'edit';

/**
 * The manifest of a type, with every field written out: what an AGENT.md of it says. A type on any harness has no
 * harness line, so saving it unchanged keeps it on any harness rather than tying it to the office's of today.
 */
const manifestOfType = ({ anyHarness, harnessId, ...type }: AgentTypeView) =>
  manifestOf({ ...type, ...(anyHarness ? {} : { harnessId }), tools: officeToolsOf(type) });

/**
 * An agent type as an AGENT.md: its fields and persona to read, the file itself, and the file to edit. A new type
 * starts from a short manifest to fill in; a manifest that does not read keeps the dialog open and says why.
 */
export function ManifestDialog({ agentTypeId }: { agentTypeId?: string }) {
  const { t } = useTranslation();
  const run = useCommand();
  const snapshot = useSnapshot();
  const floor = useCurrentFloor();
  const type = agentTypeById(snapshot, agentTypeId);
  const [view, setView] = useState<View>(type ? 'preview' : 'edit');
  const [text, setText] = useState(() =>
    type
      ? manifestOfType(type)
      : manifestOf({
          title: '',
          description: '',
          instructions: t('agentTypes.manifest.newPersona'),
          defaultRunMode: snapshot.settings.defaultRunMode,
        }),
  );
  const save = async () => {
    if (view !== 'edit') {
      setView('edit');
      return false;
    }
    const [, failure] = await run('agentTypes.saveManifest', {
      text,
      ...(type ? { agentTypeId: type.id } : floor ? { floorId: floor.id } : {}),
    });
    return !failure;
  };
  return (
    <FormDialog
      title={type ? t('agentTypes.manifest.title', { type: type.title }) : t('agentTypes.manifest.newDialog')}
      description={t('agentTypes.manifest.description')}
      submitLabel={view === 'edit' ? t('dialogs.save') : t('agentTypes.manifest.edit')}
      canSubmit={text.trim().length > 0}
      onSubmit={save}
      wide
    >
      {type && (
        <Segmented
          type="single"
          value={view}
          onValueChange={(value) => isView(value) && setView(value)}
          aria-label={t('agentTypes.manifest.views')}
          className="self-start"
        >
          {(['preview', 'source', 'edit'] as const).map((one) => (
            <SegmentedItem key={one} value={one}>
              {t(`agentTypes.manifest.view.${one}`)}
            </SegmentedItem>
          ))}
        </Segmented>
      )}
      {type && view === 'preview' && <ManifestPreview type={type} />}
      {type && view === 'source' && (
        <section aria-label={t('agentTypes.manifest.view.source')}>
          <pre className="max-h-[55vh] overflow-auto rounded-lg bg-muted p-3 font-mono text-xs whitespace-pre-wrap">
            {manifestOfType(type)}
          </pre>
        </section>
      )}
      {view === 'edit' && (
        <Textarea
          aria-label={t('agentTypes.manifest.view.edit')}
          value={text}
          onChange={(event) => setText(event.target.value)}
          className="min-h-80 font-mono text-xs"
          spellCheck={false}
          autoFocus
        />
      )}
    </FormDialog>
  );
}

function ManifestPreview({ type }: { type: AgentTypeView }) {
  const { t } = useTranslation();
  const none = t('agentTypes.manifest.none');
  const tools = officeToolsOf(type);
  const abilities = [
    type.mayWrite !== false && t('agentTypes.may.write'),
    type.mayRun !== false && t('agentTypes.may.run'),
  ].filter((one) => one !== false);
  const rows: [string, ReactNode][] = [
    [t('agentTypes.harness'), <TypeHarness key="harness" type={type} />],
    [t('agentTypes.defaultRunMode'), t(`runMode.${type.defaultRunMode}`)],
    [t('models.label'), type.model || t('models.harnessDefault')],
    [t('efforts.label'), type.effort || t('efforts.harnessDefault')],
    [t('agentTypes.tools'), tools.map((tool) => t(`agentTypes.tool.${tool}`)).join(', ') || none],
    [t('agentTypes.abilities'), abilities.join(', ') || none],
    [t('agentTypes.recurrent'), type.recurrent ? t('agentTypes.manifest.yes') : t('agentTypes.manifest.no')],
  ];
  return (
    <div className="flex max-h-[55vh] flex-col gap-4 overflow-auto">
      {type.description && <p className="text-sm text-muted-foreground">{type.description}</p>}
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <section aria-label={t('agentTypes.skills')} className="flex flex-col gap-1.5">
        <h3 className="text-sm text-muted-foreground">{t('agentTypes.skills')}</h3>
        {type.skills && type.skills.length > 0 ? (
          <ul className="flex flex-wrap gap-1.5">
            {type.skills.map((id) => (
              <li key={id}>
                <Badge variant="secondary" className="font-mono">
                  {id}
                </Badge>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{none}</p>
        )}
      </section>
      <section aria-label={t('agentTypes.manifest.persona')} className="rounded-lg border p-3">
        {type.instructions.trim() ? (
          <Markdown text={type.instructions} />
        ) : (
          <p className="text-sm text-muted-foreground">{t('agentTypes.manifest.noPersona')}</p>
        )}
      </section>
    </div>
  );
}
