import type {
  AgentTypeView,
  FolderSkillView,
  SkillView,
} from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection, useService } from '@jsfsi-core/ts-react';
import { BookOpen, Copy, Pencil, Plus, Sparkles, Trash2, Undo2, WandSparkles } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { z } from 'zod';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useSnapshot } from '../../app/OfficeHooks';
import { useCurrentFloor } from '../../app/useCurrentFloor';
import { useDialogs } from '../../components/dialogs/DialogsContext';
import { IconButton } from '../../components/IconButton';
import { Markdown } from '../../components/Markdown';
import { Badge } from '../../components/primitives/badge';
import { Button } from '../../components/primitives/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../components/primitives/dropdown-menu';
import { Input } from '../../components/primitives/input';
import { Segmented, SegmentedItem } from '../../components/primitives/segmented';
import { Textarea } from '../../components/primitives/textarea';
import { WorkshopsList } from '../../components/workshops/WorkshopsList';
import { RegistryBadge } from '../library/RegistryBadge';
import { SkillSourcesSection } from '../library/SkillSourcesSection';

export const SKILLS_PER_PAGE = 10;

/** What `skills.folder` answers. */
const folderSkills = z.object({
  skills: z.array(
    z.object({
      id: z.string(),
      description: z.string(),
      userInvocable: z.boolean(),
      text: z.string(),
      path: z.string(),
    }),
  ),
});

const TEMPLATE = '---\nname: \ndescription: \n---\n\n';

/** What a SKILL.md says after its frontmatter: the part a preview shows. */
export function skillBody(text: string): string {
  const match = /^---\n[\s\S]*?\n---\n?/.exec(text);
  return (match ? text.slice(match[0].length) : text).trim();
}

function SkillForm({
  initial,
  label,
  onSave,
  onCancel,
}: {
  initial: string;
  label: string;
  onSave: (text: string) => Promise<boolean>;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const [text, setText] = useState(initial);
  const [saving, setSaving] = useState(false);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    const saved = await onSave(text);
    setSaving(false);
    if (saved) onCancel();
  };

  return (
    <form
      onSubmit={save}
      aria-label={label}
      className="flex flex-col gap-2 rounded-lg border bg-card p-4"
    >
      <Textarea
        aria-label={t('library.text')}
        value={text}
        maxLength={100000}
        onChange={(event) => setText(event.target.value)}
        className="min-h-60 font-mono text-xs"
      />
      <p className="text-xs text-muted-foreground">{t('library.textHint')}</p>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onCancel}>
          {t('dialogs.cancel')}
        </Button>
        <Button type="submit" disabled={saving || !text.trim()}>
          {t('dialogs.save')}
        </Button>
      </div>
    </form>
  );
}

type ShownSkill = Pick<
  SkillView,
  'id' | 'description' | 'userInvocable' | 'files' | 'registry' | 'floors'
> & {
  readonly builtIn?: boolean;
  /** Given by a folder's skill; a library's skill is read with `skills.text` when it is opened. */
  readonly text?: string;
};

type SkillCardView = 'preview' | 'source' | 'files';

const isCardView = (value: string): value is SkillCardView =>
  value === 'preview' || value === 'source' || value === 'files';

/** What `skills.file` and `skills.text` answer. */
const fileText = z.object({ text: z.string() });

/** The other files of a skill's folder; one is read when picked. */
function SkillFiles({
  skillId,
  files,
}: {
  skillId: string;
  files: NonNullable<SkillView['files']>;
}) {
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const [open, setOpen] = useState<{ readonly path: string; readonly text: string }>();
  const read = async (path: string) => {
    const [value] = await run('skills.file', { skillId, path });
    const parsed = fileText.safeParse(value);
    if (parsed.success) setOpen({ path, text: parsed.data.text });
  };
  return (
    <div className="flex flex-col gap-2">
      <ul aria-label={t('library.files', { id: skillId })} className="flex flex-col gap-1">
        {files.map((file) => (
          <li key={file.path} className="flex items-center justify-between gap-2">
            <button
              type="button"
              aria-pressed={open?.path === file.path}
              className="font-mono text-xs underline-offset-2 hover:underline aria-pressed:font-semibold"
              onClick={() => void read(file.path)}
            >
              {file.path}
            </button>
            <span className="text-xs text-muted-foreground tabular-nums">
              {t('library.fileSize', { count: file.size })}
            </span>
          </li>
        ))}
      </ul>
      {open && (
        <section aria-label={open.path}>
          <pre className="whitespace-pre-wrap border-t pt-2 font-mono text-xs">{open.text}</pre>
        </section>
      )}
    </div>
  );
}

/** Gives a skill to another floor's library. */
function CopySkill({ skillId, floorId }: { skillId: string; floorId: string }) {
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const others = useSnapshot().floors.filter((floor) => floor.id !== floorId);
  if (others.length === 0) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={t('library.copy', { id: skillId })}>
          <Copy aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {others.map((floor) => (
          <DropdownMenuItem
            key={floor.id}
            onSelect={() => void run('skills.copy', { skillId, floorId: floor.id })}
          >
            {t('library.copyTo', { floor: floor.name })}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** A skill's card: the library's own can be edited and removed; one a floor's folder keeps (`path`) only read. */
function SkillCard({
  skill,
  usedBy = [],
  path,
  floorId,
}: {
  skill: ShownSkill;
  usedBy?: readonly AgentTypeView[];
  path?: string;
  /** The floor whose library shows it: removing takes it from that floor's library. */
  floorId?: string;
}) {
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const [editing, setEditing] = useState(false);
  const [view, setView] = useState<SkillCardView>('preview');
  const [confirming, setConfirming] = useState(false);
  const { openDialog } = useDialogs();
  const [loaded, setLoaded] = useState<string>();
  const [failed, setFailed] = useState(false);
  // Counts the times Edit was pressed: each one reads the text again, whereas leaving edit mode does not.
  const [edits, setEdits] = useState(0);
  const text = skill.text ?? loaded;
  const wantsText = skill.text === undefined && (editing || view !== 'files');
  // Read again each time the card opens (or leaves the files view) and each time an edit begins, so Edit and Save
  // never work on a text another client or a registry sync has since replaced.
  useEffect(() => {
    if (!wantsText) return;
    let current = true;
    setLoaded(undefined);
    setFailed(false);
    void run('skills.text', { skillId: skill.id }).then(([value]) => {
      if (!current) return;
      const parsed = fileText.safeParse(value);
      if (parsed.success) {
        setLoaded(parsed.data.text);
        return;
      }
      // The refusal toast says why; leave edit mode so the card is not stuck without a way out.
      setFailed(true);
      setEditing(false);
    });
    return () => {
      current = false;
    };
  }, [wantsText, edits, run, skill.id]);
  const floorName = useSnapshot().floors.find((floor) => floor.id === floorId)?.name;
  // An office-wide skill leaves this floor alone: other floors keep it, and it can come back.
  const onlyHere = floorName !== undefined && skill.floors === undefined;

  if (editing && text === undefined && !failed) {
    return (
      <p role="status" className="text-xs text-muted-foreground">
        {t('library.loadingText', { id: skill.id })}
      </p>
    );
  }
  if (editing && text !== undefined) {
    return (
      <SkillForm
        initial={text}
        label={t('library.editSkill', { id: skill.id })}
        onSave={async (next) => {
          const saved = !(await run('skills.update', { skillId: skill.id, text: next }))[1];
          if (saved) setLoaded(next);
          return saved;
        }}
        onCancel={() => setEditing(false)}
      />
    );
  }

  return (
    <li aria-label={skill.id} className="flex flex-col gap-2 rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="basis-full font-mono text-sm font-medium wrap-anywhere sm:basis-0 sm:flex-1">
          {skill.id}
        </h2>
        {skill.builtIn && <Badge variant="secondary">{t('library.builtIn')}</Badge>}
        {skill.registry && <RegistryBadge registry={skill.registry} />}
        {skill.userInvocable && <Badge variant="outline">{t('library.userInvocable')}</Badge>}
        <Segmented
          type="single"
          value={view}
          onValueChange={(value) => isCardView(value) && setView(value)}
          aria-label={t('library.view', { id: skill.id })}
        >
          <SegmentedItem value="preview">{t('library.preview')}</SegmentedItem>
          <SegmentedItem value="source">{t('library.source')}</SegmentedItem>
          {skill.files && (
            <SegmentedItem value="files">
              {t('library.filesTab', { count: skill.files.length })}
            </SegmentedItem>
          )}
        </Segmented>
      </div>
      <p className="text-sm text-muted-foreground">{skill.description}</p>
      <div className="max-h-64 overflow-auto rounded-md border bg-muted/30 p-3 text-sm">
        {view !== 'files' && text === undefined && !failed && (
          <p role="status" className="text-xs text-muted-foreground">
            {t('library.loadingText', { id: skill.id })}
          </p>
        )}
        {view !== 'files' && text === undefined && failed && (
          <p role="alert" className="text-xs text-destructive">
            {t('library.textFailed', { id: skill.id })}
          </p>
        )}
        {view === 'preview' && text !== undefined && <Markdown text={skillBody(text)} />}
        {view === 'source' && text !== undefined && (
          <pre className="whitespace-pre-wrap font-mono text-xs">{text}</pre>
        )}
        {view === 'files' && skill.files && <SkillFiles skillId={skill.id} files={skill.files} />}
      </div>
      {path ? (
        <p className="font-mono text-xs text-muted-foreground">{path}</p>
      ) : (
        <p className="text-xs text-muted-foreground">
          {usedBy.length > 0
            ? t('library.usedBy', { types: usedBy.map((type) => type.title).join(', ') })
            : t('library.unused')}
        </p>
      )}
      {path ? null : skill.registry ? (
        <p className="text-xs text-muted-foreground">{t('library.readOnly')}</p>
      ) : confirming ? (
        <fieldset className="flex flex-wrap items-center gap-2 text-sm">
          <span className="flex-1">
            {onlyHere
              ? t('library.confirmRemoveHere', { id: skill.id, floor: floorName })
              : t('library.confirmRemove', { id: skill.id })}
          </span>
          <Button size="sm" variant="outline" onClick={() => setConfirming(false)}>
            {t('dialogs.cancel')}
          </Button>
          <Button
            size="sm"
            variant="destructive"
            onClick={() =>
              void run('skills.remove', { skillId: skill.id, ...(floorId ? { floorId } : {}) })
            }
          >
            {t('library.removeShort')}
          </Button>
        </fieldset>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <IconButton
            label={t('workshops.changeWith', { name: skill.id })}
            onClick={() =>
              openDialog({ kind: 'workshop', workshopKind: 'skill', targetId: skill.id })
            }
          >
            <WandSparkles aria-hidden />
          </IconButton>
          <IconButton
            label={t('library.edit')}
            onClick={() => {
              setEdits((count) => count + 1);
              setEditing(true);
            }}
          >
            <Pencil aria-hidden />
          </IconButton>
          {floorId && <CopySkill skillId={skill.id} floorId={floorId} />}
          <IconButton
            label={t('library.remove', { id: skill.id })}
            onClick={() => setConfirming(true)}
          >
            <Trash2 aria-hidden />
          </IconButton>
        </div>
      )}
    </li>
  );
}

/** The office-wide skills the floor removed from its library, each of which it can add back. */
function RemovedHere({ floorId, floorName }: { floorId: string; floorName: string }) {
  const selectors = useInjection(OfficeSelectors);
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const removed = selectors.skillsRemovedFrom(useSnapshot(), floorId);
  if (removed.length === 0) return null;
  return (
    <section
      aria-label={t('library.removedHere', { floor: floorName })}
      className="mt-4 flex flex-col gap-3"
    >
      <h2 className="font-medium">{t('library.removedHere', { floor: floorName })}</h2>
      <p className="-mt-2 text-xs text-muted-foreground">{t('library.removedHereHint')}</p>
      <ul className="flex flex-col gap-2">
        {removed.map((skill) => (
          <li
            key={skill.id}
            aria-label={skill.id}
            className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed bg-card/50 p-3"
          >
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-sm wrap-anywhere">{skill.id}</span>
                {skill.builtIn && <Badge variant="secondary">{t('library.builtIn')}</Badge>}
              </span>
              <span className="text-xs text-muted-foreground">{skill.description}</span>
            </div>
            <Button
              size="sm"
              variant="outline"
              aria-label={t('library.addBackLabel', { id: skill.id, floor: floorName })}
              onClick={() => void run('skills.copy', { skillId: skill.id, floorId })}
            >
              <Undo2 aria-hidden />
              {t('library.addBack')}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The library's skill actions: write one with an agent, or add one by hand. */
export function SkillsActions({ adding, onAdd }: { adding: boolean; onAdd: () => void }) {
  const { t } = useTranslation();
  const { openDialog } = useDialogs();
  return (
    <>
      <Button onClick={() => openDialog({ kind: 'workshop', workshopKind: 'skill' })}>
        <Sparkles />
        {t('workshops.write')}
      </Button>
      <Button variant="outline" onClick={onAdd} disabled={adding}>
        <Plus />
        {t('library.add')}
      </Button>
    </>
  );
}

/**
 * The library's skills, next to the agent types and the rules: the SKILL.md instructions agent types give their people.
 * On a floor, its library's skills (the office-wide ones it kept and its own) and the skills its folder brings.
 */
export function SkillsTab({ adding, onAdded }: { adding: boolean; onAdded: () => void }) {
  const selectors = useInjection(OfficeSelectors);
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const snapshot = useSnapshot();
  const floor = useCurrentFloor();
  const floorId = floor?.id;
  const { data: folderSkillsRead = [] } = useService(
    {
      service: async (): Promise<readonly FolderSkillView[]> => {
        if (!floorId) return [];
        const read = folderSkills.safeParse((await run('skills.folder', { floorId }))[0]);
        return read.success ? read.data.skills : [];
      },
    },
    [run, floorId],
  );
  const inFolder = floorId ? folderSkillsRead : [];
  const [filter, setFilter] = useState('');
  const [page, setPage] = useState(0);
  const wanted = filter.trim().toLowerCase();
  const library = selectors.skillsOnFloor(snapshot, floor?.id);
  const matching = library.filter(
    (skill) => !wanted || `${skill.id} ${skill.description}`.toLowerCase().includes(wanted),
  );
  const pages = Math.max(1, Math.ceil(matching.length / SKILLS_PER_PAGE));
  const current = Math.min(page, pages - 1);
  const shown = matching.slice(current * SKILLS_PER_PAGE, (current + 1) * SKILLS_PER_PAGE);
  const usedBy = (id: string) =>
    selectors.listedTypes(snapshot, floor?.id).filter((type) => type.skills?.includes(id));

  return (
    <div className="flex flex-col gap-3">
      <div className="px-0 empty:hidden">
        <WorkshopsList kind="skill" />
      </div>
      {adding && (
        <SkillForm
          initial={TEMPLATE}
          label={t('library.add')}
          onSave={async (text) =>
            !(await run('skills.add', { text, ...(floor ? { floorId: floor.id } : {}) }))[1]
          }
          onCancel={onAdded}
        />
      )}
      {library.length > 0 && (
        <Input
          type="search"
          aria-label={t('library.filter')}
          placeholder={t('library.filter')}
          value={filter}
          onChange={(event) => {
            setFilter(event.target.value);
            setPage(0);
          }}
        />
      )}
      <ul className="flex flex-col gap-3">
        {shown.map((skill) => (
          <SkillCard key={skill.id} skill={skill} usedBy={usedBy(skill.id)} floorId={floor?.id} />
        ))}
      </ul>
      {library.length === 0 ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <BookOpen className="size-4" />
          {t('library.none')}
        </p>
      ) : (
        matching.length === 0 && (
          <p className="text-sm text-muted-foreground">{t('library.noMatch')}</p>
        )
      )}
      {floor && <RemovedHere floorId={floor.id} floorName={floor.name} />}
      {floor && inFolder.length > 0 && (
        <section
          aria-label={t('library.inFolder', { floor: floor.name })}
          className="mt-4 flex flex-col gap-3"
        >
          <h2 className="font-medium">{t('library.inFolder', { floor: floor.name })}</h2>
          <p className="-mt-2 text-xs text-muted-foreground">{t('library.inFolderHint')}</p>
          <ul className="flex flex-col gap-3">
            {inFolder.map((skill) => (
              <SkillCard key={skill.path} skill={skill} path={skill.path} />
            ))}
          </ul>
        </section>
      )}
      {pages > 1 && (
        <nav
          aria-label={t('skills.title')}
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
      <SkillSourcesSection />
    </div>
  );
}
