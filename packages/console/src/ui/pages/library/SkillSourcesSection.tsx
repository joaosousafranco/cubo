import type {
  FloorView,
  SkillSourceView,
  SourceSkillView,
} from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import {
  ChevronDown,
  ChevronRight,
  Download,
  GitBranch,
  Globe,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { type FormEvent, useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { z } from 'zod';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';

import { useSnapshot } from '../../app/OfficeHooks';
import { useCurrentFloor } from '../../app/useCurrentFloor';
import { IconButton } from '../../components/IconButton';
import { InfoTip } from '../../components/InfoTip';
import { Badge } from '../../components/primitives/badge';
import { Button } from '../../components/primitives/button';
import { Input } from '../../components/primitives/input';
import { Segmented, SegmentedItem } from '../../components/primitives/segmented';
import { Switch } from '../../components/primitives/switch';
import { cn } from '../../components/primitives/utils';

/** How many of a source's skills show before the user filters. */
export const SOURCE_SKILLS_SHOWN = 50;

/** What `skillSources.browse` answers. */
const browsed = z.object({
  skills: z.array(
    z.object({
      name: z.string(),
      description: z.string(),
      origin: z.string(),
      ref: z.string(),
      files: z.number(),
      installed: z.boolean(),
      kind: z.literal('agentType').optional(),
    }),
  ),
});

type Kind = SkillSourceView['kind'];

/** A switch with its label beside it. */
function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (on: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="flex items-center gap-2 text-sm">
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
      <label htmlFor={id}>{label}</label>
    </div>
  );
}

/** A git repository's name, pin and sync at start, as the user writes them. */
type RegistryFields = {
  readonly name: string;
  readonly ref: string;
  readonly syncAtStart: boolean;
};

function RegistryInputs({
  fields,
  git,
  onChange,
}: {
  fields: RegistryFields;
  git: boolean;
  onChange: (fields: RegistryFields) => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <Input
        name="source-name"
        autoComplete="off"
        aria-label={t('library.sourceName')}
        placeholder={t('library.sourceName')}
        maxLength={80}
        value={fields.name}
        onChange={(event) => onChange({ ...fields, name: event.target.value })}
      />
      {git && (
        <>
          <Input
            name="source-ref"
            autoComplete="off"
            spellCheck={false}
            aria-label={t('library.sourceRef')}
            placeholder={t('library.refPlaceholder')}
            value={fields.ref}
            onChange={(event) => onChange({ ...fields, ref: event.target.value })}
          />
          <Toggle
            label={t('library.syncAtStart')}
            checked={fields.syncAtStart}
            onChange={(syncAtStart) => onChange({ ...fields, syncAtStart })}
          />
        </>
      )}
    </>
  );
}

function AddSourceForm({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const floor = useCurrentFloor();
  const [kind, setKind] = useState<Kind>('registry');
  const [url, setUrl] = useState('');
  const [fields, setFields] = useState<RegistryFields>({ name: '', ref: '', syncAtStart: false });
  const [onlyHere, setOnlyHere] = useState(true);
  const [saving, setSaving] = useState(false);

  const add = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    const git = kind === 'git';
    const [, failure] = await run('skillSources.add', {
      kind,
      url: url.trim(),
      ...(fields.name.trim() ? { name: fields.name.trim() } : {}),
      ...(git && fields.ref.trim() ? { ref: fields.ref.trim() } : {}),
      ...(git && fields.syncAtStart ? { syncAtStart: true } : {}),
      ...(floor && onlyHere ? { floorId: floor.id } : {}),
    });
    setSaving(false);
    if (!failure) onDone();
  };

  return (
    <form
      onSubmit={add}
      aria-label={t('library.addSource')}
      className="flex flex-col gap-3 rounded-lg border bg-card p-4"
    >
      <Segmented
        type="single"
        value={kind}
        onValueChange={(value) => setKind(value === 'git' ? 'git' : 'registry')}
        aria-label={t('library.sourceKind')}
        className="self-start"
      >
        <SegmentedItem value="registry">
          <Globe className="size-4" aria-hidden />
          {t('library.registry')}
        </SegmentedItem>
        <SegmentedItem value="git">
          <GitBranch className="size-4" aria-hidden />
          {t('library.git')}
        </SegmentedItem>
      </Segmented>
      <Input
        type="url"
        name="source-url"
        autoComplete="off"
        spellCheck={false}
        aria-label={t('library.sourceUrl')}
        placeholder={t(kind === 'git' ? 'library.gitPlaceholder' : 'library.registryPlaceholder')}
        value={url}
        onChange={(event) => setUrl(event.target.value)}
      />
      <RegistryInputs fields={fields} git={kind === 'git'} onChange={setFields} />
      {floor && (
        <Toggle
          label={t('library.onlyThisFloor', { floor: floor.name })}
          checked={onlyHere}
          onChange={setOnlyHere}
        />
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onDone}>
          {t('dialogs.cancel')}
        </Button>
        <Button type="submit" disabled={saving || !url.trim()}>
          {t('library.addSourceShort')}
        </Button>
      </div>
    </form>
  );
}

/** A skill the source offers: installed already, or a button that installs it. */
function SourceSkillRow({
  skill,
  onInstall,
}: {
  skill: SourceSkillView;
  onInstall: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const [installing, setInstalling] = useState(false);
  const install = async () => {
    setInstalling(true);
    await onInstall();
    setInstalling(false);
  };
  return (
    <li aria-label={skill.name} className="flex items-start gap-3 py-2">
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 text-sm font-medium wrap-anywhere">
          <span className={cn(skill.kind !== 'agentType' && 'font-mono')}>{skill.name}</span>
          {skill.kind === 'agentType' && (
            <Badge variant="outline">{t('library.agentTypeBadge')}</Badge>
          )}
        </p>
        {skill.description && <p className="text-xs text-muted-foreground">{skill.description}</p>}
        <p className="font-mono text-xs text-muted-foreground wrap-anywhere" translate="no">
          {skill.origin}
          {skill.files > 0 && ` · ${t('library.otherFiles', { count: skill.files })}`}
        </p>
      </div>
      {skill.installed ? (
        <Badge variant="secondary">{t('library.installed')}</Badge>
      ) : (
        <IconButton
          label={t('library.install', { name: skill.name })}
          disabled={installing}
          onClick={() => void install()}
        >
          {installing ? <Loader2 className="animate-spin" aria-hidden /> : <Download aria-hidden />}
        </IconButton>
      )}
    </li>
  );
}

/** A source's skills, read when the user opens it, with a filter. */
function SourceSkills({ source }: { source: SkillSourceView }) {
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const [skills, setSkills] = useState<readonly SourceSkillView[]>();
  const [filter, setFilter] = useState('');

  useEffect(() => {
    let current = true;
    void run('skillSources.browse', { sourceId: source.id }).then(([value]) => {
      const read = browsed.safeParse(value);
      if (current) setSkills(read.success ? read.data.skills : []);
    });
    return () => {
      current = false;
    };
  }, [run, source.id]);

  if (!skills) {
    return (
      <p role="status" className="flex items-center gap-2 py-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" aria-hidden />
        {t('library.reading')}
      </p>
    );
  }
  if (skills.length === 0)
    return <p className="py-2 text-sm text-muted-foreground">{t('library.noSourceSkills')}</p>;

  const wanted = filter.trim().toLowerCase();
  const matching = skills.filter(
    (skill) =>
      !wanted ||
      `${skill.name} ${skill.origin} ${skill.description}`.toLowerCase().includes(wanted),
  );
  const shown = matching.slice(0, SOURCE_SKILLS_SHOWN);
  const install = async (skill: SourceSkillView) => {
    const [, failure] = await run('skillSources.install', { sourceId: source.id, ref: skill.ref });
    if (!failure)
      setSkills(
        skills.map((each) => (each.ref === skill.ref ? { ...each, installed: true } : each)),
      );
  };

  return (
    <section
      aria-label={t('library.sourceSkills', { url: source.url })}
      className="flex flex-col gap-2 pt-2"
    >
      <Input
        type="search"
        aria-label={t('library.filterSource')}
        placeholder={t('library.filterSource')}
        value={filter}
        onChange={(event) => setFilter(event.target.value)}
      />
      <ul className="divide-y">
        {shown.map((skill) => (
          <SourceSkillRow key={skill.ref} skill={skill} onInstall={() => install(skill)} />
        ))}
      </ul>
      {matching.length > shown.length && (
        <p className="text-xs text-muted-foreground">
          {t('library.shownOf', { shown: shown.length, count: matching.length })}
        </p>
      )}
    </section>
  );
}

/** Where a git source's last sync stands: running, what it brought and where from, or why it failed. */
function SyncLine({ source }: { source: SkillSourceView }) {
  const { t, i18n } = useTranslation();
  const sync = source.sync;
  if (!sync) return <p className="text-xs text-muted-foreground">{t('library.neverSynced')}</p>;
  if (sync.state === 'syncing') {
    return (
      <p role="status" className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Loader2 className="size-3 animate-spin" aria-hidden />
        {t('library.syncing')}
      </p>
    );
  }
  const when = new Date(sync.at).toLocaleString(i18n.language, {
    dateStyle: 'short',
    timeStyle: 'short',
  });
  return (
    <div className="flex flex-col gap-0.5 text-xs text-muted-foreground">
      {sync.commit && (
        <p>
          {t('library.syncedAt', { when, commit: sync.commit.slice(0, 7) })}
          {' · '}
          {t('library.syncedSkills', { count: sync.skills ?? 0 })}
          {' · '}
          {t('library.syncedTypes', { count: sync.agentTypes ?? 0 })}
        </p>
      )}
      {sync.taken && (
        <p className="wrap-anywhere">{t('library.taken', { names: sync.taken.join(', ') })}</p>
      )}
      {sync.unreadable && <p>{t('library.unreadable', { count: sync.unreadable })}</p>}
      {sync.state === 'failed' && (
        <p className="text-destructive wrap-anywhere">
          {t('library.syncFailed', { message: sync.message })}
        </p>
      )}
    </div>
  );
}

/** The floors a source is on once it is turned on or off on one floor. */
export function floorsWith(
  source: SkillSourceView,
  floor: FloorView,
  on: boolean,
  every: readonly FloorView[],
): string[] | null {
  const current = source.floors ?? every.map((one) => one.id);
  const floors = on
    ? [...new Set([...current, floor.id])]
    : current.filter((id) => id !== floor.id);
  return every.every((one) => floors.includes(one.id)) ? null : floors;
}

/** A source's name, pin and sync at start, changed in place. */
function EditSource({ source, onDone }: { source: SkillSourceView; onDone: () => void }) {
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const [fields, setFields] = useState<RegistryFields>({
    name: source.name ?? '',
    ref: source.ref ?? '',
    syncAtStart: source.syncAtStart === true,
  });
  const save = async (event: FormEvent) => {
    event.preventDefault();
    const git = source.kind === 'git';
    const [, failure] = await run('skillSources.update', {
      sourceId: source.id,
      name: fields.name.trim() || null,
      ...(git ? { ref: fields.ref.trim() || null, syncAtStart: fields.syncAtStart } : {}),
    });
    if (!failure) onDone();
  };
  return (
    <form
      onSubmit={save}
      aria-label={t('library.editSource', { name: source.name ?? source.url })}
      className="flex flex-col gap-2 pt-2"
    >
      <RegistryInputs fields={fields} git={source.kind === 'git'} onChange={setFields} />
      <div className="flex justify-end gap-2">
        <Button type="button" size="sm" variant="outline" onClick={onDone}>
          {t('dialogs.cancel')}
        </Button>
        <Button type="submit" size="sm">
          {t('library.saveSource')}
        </Button>
      </div>
    </form>
  );
}

function SourceRow({ source }: { source: SkillSourceView }) {
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const { floors } = useSnapshot();
  const floor = useCurrentFloor();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const KindIcon = source.kind === 'git' ? GitBranch : Globe;
  const name = source.name ?? source.url;
  const git = source.kind === 'git';
  const onHere =
    floor !== undefined && (source.floors === undefined || source.floors.includes(floor.id));

  return (
    <li aria-label={source.url} className="flex flex-col gap-1 rounded-lg border bg-card px-3 py-2">
      <div className="flex items-center gap-2">
        <KindIcon
          role="img"
          className="size-4 shrink-0 text-muted-foreground"
          aria-label={t(`library.${source.kind}`)}
          aria-hidden={false}
        />
        <span className="flex min-w-0 flex-1 flex-col">
          {source.name && <span className="truncate text-sm font-medium">{source.name}</span>}
          <span
            className={cn(
              'truncate font-mono',
              source.name ? 'text-xs text-muted-foreground' : 'text-sm',
            )}
            title={source.url}
            translate="no"
          >
            {source.url}
          </span>
        </span>
        {source.ref && (
          <Badge
            variant="outline"
            className="font-mono"
            title={t('library.pinned', { ref: source.ref })}
          >
            {source.ref}
          </Badge>
        )}
        {source.sync?.route && (
          <Badge variant="secondary">
            {t('library.route', { route: source.sync.route.toUpperCase() })}
          </Badge>
        )}
        {git && (
          <IconButton
            label={t('library.sync', { name })}
            disabled={source.sync?.state === 'syncing'}
            onClick={() => void run('skillSources.sync', { sourceId: source.id })}
          >
            <RefreshCw
              className={cn(source.sync?.state === 'syncing' && 'animate-spin')}
              aria-hidden
            />
          </IconButton>
        )}
        <IconButton label={t('library.editSource', { name })} onClick={() => setEditing(!editing)}>
          <Pencil aria-hidden />
        </IconButton>
        <IconButton
          label={t(open ? 'library.hide' : 'library.browse', { url: source.url })}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />}
        </IconButton>
        <IconButton
          label={t('library.removeSource', { url: source.url })}
          onClick={() => setConfirming(true)}
        >
          <Trash2 aria-hidden />
        </IconButton>
      </div>
      {git && (
        <div className="flex flex-wrap items-start justify-between gap-2 pl-6">
          <SyncLine source={source} />
          {floor && (
            <Toggle
              label={t('library.onFloor', { floor: floor.name })}
              checked={onHere}
              onChange={(on) =>
                void run('skillSources.update', {
                  sourceId: source.id,
                  floors: floorsWith(source, floor, on, floors),
                })
              }
            />
          )}
        </div>
      )}
      {editing && <EditSource source={source} onDone={() => setEditing(false)} />}
      {confirming && (
        <fieldset className="flex flex-wrap items-center gap-2 pt-2 text-sm">
          <span className="flex-1">{t('library.confirmRemoveSource', { url: source.url })}</span>
          <Button size="sm" variant="outline" onClick={() => setConfirming(false)}>
            {t('dialogs.cancel')}
          </Button>
          <Button
            size="sm"
            variant="destructive"
            onClick={() => void run('skillSources.remove', { sourceId: source.id })}
          >
            {t('library.removeShort')}
          </Button>
        </fieldset>
      )}
      {open && <SourceSkills source={source} />}
    </li>
  );
}

/** Where the library installs skills from: registry sites and git repositories, each browsed for its skills. */
export function SkillSourcesSection() {
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const { skillSources } = useSnapshot();
  const [adding, setAdding] = useState(false);

  return (
    <section aria-label={t('library.sources')} className="mt-6 flex flex-col gap-3">
      <div className="flex items-center gap-1">
        <h2 className="font-medium">{t('library.sources')}</h2>
        <InfoTip topic={t('library.sources')}>{t('library.sourcesAbout')}</InfoTip>
        <span className="flex-1" />
        {skillSources.some((source) => source.kind === 'git') && (
          <IconButton
            label={t('library.syncAll')}
            variant="outline"
            size="icon"
            disabled={skillSources.some((source) => source.sync?.state === 'syncing')}
            onClick={() => void run('skillSources.sync', {})}
          >
            <RefreshCw aria-hidden />
          </IconButton>
        )}
        <IconButton
          label={t('library.addSource')}
          variant="outline"
          size="icon"
          disabled={adding}
          onClick={() => setAdding(true)}
        >
          <Plus aria-hidden />
        </IconButton>
      </div>
      {adding && <AddSourceForm onDone={() => setAdding(false)} />}
      {skillSources.length === 0 && !adding ? (
        <p className="text-sm text-muted-foreground">{t('library.noSources')}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {skillSources.map((source) => (
            <SourceRow key={source.id} source={source} />
          ))}
        </ul>
      )}
    </section>
  );
}
