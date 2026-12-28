import type { FloorView, RuleView } from '@cubo/contract/contract/OfficeSnapshot';
import type { LimitTarget, RuleKind } from '@cubo/contract/kernel/Rules';
import { WrittenOutTexts } from '@cubo/contract/kernel/WrittenOutTexts';
import { useInjection } from '@jsfsi-core/ts-react';
import { Check, Pencil, Plus, Sparkles, Trash2, X } from 'lucide-react';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useSnapshot } from '../../app/OfficeHooks';
import { useDialogs } from '../../components/dialogs/DialogsContext';
import { IconButton } from '../../components/IconButton';
import { Badge } from '../../components/primitives/badge';
import { Button } from '../../components/primitives/button';
import { Input } from '../../components/primitives/input';
import { Segmented, SegmentedItem } from '../../components/primitives/segmented';
import { NativeSelect } from '../../components/primitives/select';
import { Switch } from '../../components/primitives/switch';
import { Textarea } from '../../components/primitives/textarea';
import { WorkshopsList } from '../../components/workshops/WorkshopsList';
import { useRuleText } from './ruleText';

type Draft = {
  readonly title: string;
  readonly text: string;
  readonly limitOn: LimitTarget;
  readonly everyFloor: boolean;
  readonly agentTypeId: string;
};

const SECTIONS = [
  {
    kind: 'limit',
    label: 'rules.limits',
    tag: 'rules.limitsTag',
    hint: 'rules.limitsHint',
    add: 'rules.addLimit',
  },
  {
    kind: 'check',
    label: 'rules.checks',
    tag: 'rules.checksTag',
    hint: 'rules.checksHint',
    add: 'rules.addCheck',
  },
  {
    kind: 'instruction',
    label: 'rules.instructions',
    tag: 'rules.instructionsTag',
    hint: 'rules.instructionsHint',
    add: 'rules.addInstruction',
  },
  {
    kind: 'allow',
    label: 'rules.allowed',
    tag: 'rules.allowedTag',
    hint: 'rules.allowedHint',
    add: 'rules.addAllowed',
  },
] as const;

const TEXT_LABEL = {
  limit: 'rules.pattern',
  check: 'rules.command',
  instruction: 'rules.instruction',
  allow: 'rules.request',
  sentence: 'rules.instruction',
} as const;

const PLACEHOLDER = {
  check: 'rules.commandPlaceholder',
  instruction: 'rules.instructionPlaceholder',
  allow: 'rules.requestPlaceholder',
  sentence: 'rules.instructionPlaceholder',
} as const;

/** The kinds a form writes: a rule for one exact request is made by “Always” on its card alone. */
type WrittenKind = Exclude<RuleKind, 'exact'>;

const MAX_TEXT: Readonly<Record<WrittenKind, number>> = {
  sentence: 400,
  limit: 400,
  check: 1000,
  instruction: 4000,
  allow: 400,
};

function draftOf(rule: RuleView | undefined): Draft {
  return {
    title: rule?.title ?? '',
    text: rule?.text ?? '',
    limitOn: rule?.limitOn ?? 'path',
    everyFloor: rule ? rule.floorId === undefined : false,
    agentTypeId: rule?.agentTypeId ?? '',
  };
}

function RuleForm({
  kind,
  floor,
  rule,
  onDone,
}: {
  kind: WrittenKind;
  floor: FloorView;
  rule?: RuleView;
  onDone: () => void;
}) {
  const selectors = useInjection(OfficeSelectors);
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const texts = useInjection(WrittenOutTexts);
  const types = selectors.listedTypes(useSnapshot(), floor.id);
  const [draft, setDraft] = useState(() => draftOf(rule));
  const [saving, setSaving] = useState(false);
  const change = (changes: Partial<Draft>) => setDraft((now) => ({ ...now, ...changes }));

  const submit = async (): Promise<boolean> => {
    const limitOn = kind === 'limit' ? { limitOn: draft.limitOn } : {};
    const [, failure] = rule
      ? await run('rules.update', {
          ruleId: rule.id,
          title: draft.title,
          text: draft.text,
          ...limitOn,
          floorId: draft.everyFloor ? null : floor.id,
          agentTypeId: draft.agentTypeId || null,
        })
      : await run('rules.add', {
          kind,
          title: draft.title,
          text: draft.text,
          ...limitOn,
          // Yours, typed here: it covers any request with its title.
          ...(kind === 'allow' ? { byTitle: true as const } : {}),
          ...(draft.everyFloor ? {} : { floorId: floor.id }),
          ...(draft.agentTypeId ? { agentTypeId: draft.agentTypeId } : {}),
        });
    return !failure;
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    const saved = await submit();
    setSaving(false);
    if (saved) onDone();
  };

  const textLabel = TEXT_LABEL[kind];
  const placeholder =
    kind === 'limit'
      ? draft.limitOn === 'path'
        ? t('rules.pathPlaceholder')
        : t('rules.commandPatternPlaceholder')
      : t(PLACEHOLDER[kind]);

  return (
    <form
      onSubmit={save}
      aria-label={
        rule
          ? t('rules.edit', { title: texts.writtenOut(rule.title) })
          : t(SECTIONS.find((s) => s.kind === kind)!.add)
      }
      className="flex flex-col gap-3 rounded-lg border bg-card p-4"
    >
      <Input
        aria-label={t('rules.title')}
        placeholder={t('rules.title')}
        value={draft.title}
        maxLength={80}
        onChange={(event) => change({ title: event.target.value })}
      />
      {kind === 'limit' && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">{t('rules.limitOn')}</span>
          <Segmented
            type="single"
            aria-label={t('rules.limitOn')}
            value={draft.limitOn}
            onValueChange={(value) => {
              if (value === 'command' || value === 'path') change({ limitOn: value });
            }}
          >
            <SegmentedItem value="path">{t('rules.limitPath')}</SegmentedItem>
            <SegmentedItem value="command">{t('rules.limitCommand')}</SegmentedItem>
          </Segmented>
        </div>
      )}
      {kind === 'instruction' ? (
        <Textarea
          aria-label={t(textLabel)}
          placeholder={placeholder}
          value={draft.text}
          maxLength={MAX_TEXT[kind]}
          onChange={(event) => change({ text: event.target.value })}
          className="min-h-20"
        />
      ) : (
        <Input
          aria-label={t(textLabel)}
          placeholder={placeholder}
          value={draft.text}
          maxLength={MAX_TEXT[kind]}
          onChange={(event) => change({ text: event.target.value })}
          className="font-mono"
        />
      )}
      {kind === 'allow' && (
        <p className="text-xs text-muted-foreground">{t('rules.byTitleHint')}</p>
      )}
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          {t('rules.floorScope')}
          <NativeSelect
            value={draft.everyFloor ? 'every' : 'this'}
            onChange={(event) => change({ everyFloor: event.target.value === 'every' })}
          >
            <option value="this">
              {t('rules.thisFloor')} · {floor.name}
            </option>
            <option value="every">{t('rules.everyFloor')}</option>
          </NativeSelect>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          {t('rules.typeScope')}
          <NativeSelect
            value={draft.agentTypeId}
            onChange={(event) => change({ agentTypeId: event.target.value })}
          >
            <option value="">{t('rules.everyType')}</option>
            {types.map((type) => (
              <option key={type.id} value={type.id}>
                {type.title}
              </option>
            ))}
          </NativeSelect>
        </label>
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onDone}>
          {t('dialogs.cancel')}
        </Button>
        <Button type="submit" disabled={saving || !draft.title.trim() || !draft.text.trim()}>
          {t('rules.save')}
        </Button>
      </div>
    </form>
  );
}

/** Where a rule applies and who made it, in a few words. */
function RuleScope({ rule }: { rule: RuleView }) {
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const type = rule.agentTypeId
    ? snapshot.agentTypes.find((each) => each.id === rule.agentTypeId)
    : undefined;
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <Badge variant="outline">{rule.floorId ? t('rules.thisFloor') : t('rules.everyFloor')}</Badge>
      <Badge variant="outline">{type?.title ?? rule.agentTypeId ?? t('rules.everyType')}</Badge>
      <span className="text-xs text-muted-foreground">
        {rule.builtIn
          ? t('rules.builtIn')
          : rule.proposedBy
            ? t('rules.proposedBy', { name: rule.proposedBy.name })
            : t('rules.byYou')}
      </span>
    </span>
  );
}

function RuleItem({ rule, floor }: { rule: RuleView; floor: FloorView }) {
  const { t, i18n } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const texts = useInjection(WrittenOutTexts);
  const read = useRuleText()(rule);
  // For reading only: the rule is kept, edited and matched as it was written.
  const shown = { title: texts.writtenOut(read.title), text: texts.writtenOut(read.text) };
  const title = texts.writtenOut(rule.title);
  const [editing, setEditing] = useState(false);
  // A rule from before holds only a title: it allows nothing until you confirm it, by “Always” or by writing it again.
  const old = rule.kind === 'allow' && !rule.builtIn && !rule.byTitle;
  if (editing && rule.kind !== 'exact') {
    return (
      <li>
        <RuleForm kind={rule.kind} floor={floor} rule={rule} onDone={() => setEditing(false)} />
      </li>
    );
  }
  const lead =
    rule.kind === 'limit'
      ? rule.limitOn === 'path'
        ? t('rules.noEditsTo')
        : t('rules.noCommands')
      : rule.kind === 'check'
        ? t('rules.mustPass')
        : rule.kind === 'exact'
          ? t('rules.goesAheadExact')
          : rule.kind === 'allow'
            ? t(old ? 'rules.oldRequest' : 'rules.goesAhead')
            : undefined;
  return (
    <li
      className={`flex flex-col gap-2 rounded-lg border bg-card p-4 ${rule.off ? 'opacity-60' : ''}`}
    >
      <div className="flex flex-wrap items-start gap-2">
        <h3 className="min-w-40 flex-1 font-medium">{shown.title}</h3>
        {old ? (
          <Badge variant="outline">{t('rules.confirmAgain')}</Badge>
        ) : (
          <Switch
            checked={!rule.off}
            aria-label={t('rules.on', { title: shown.title })}
            onCheckedChange={(on) => void run('rules.update', { ruleId: rule.id, off: !on })}
          />
        )}
      </div>
      {lead ? (
        <p className="text-sm">
          <span className="text-muted-foreground">{lead} </span>
          {/* A rule for one exact request keeps no text of it: its title, above, is all there is to show. */}
          {rule.kind !== 'exact' && (
            <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs whitespace-pre-wrap">
              {shown.text}
            </code>
          )}
        </p>
      ) : (
        <p className="whitespace-pre-wrap text-sm text-muted-foreground">{shown.text}</p>
      )}
      {old && <p className="text-sm text-muted-foreground">{t('rules.confirmAgainHow')}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <RuleScope rule={rule} />
        {/* Two rules for one exact request may share a title: when each was made tells them apart. */}
        {rule.kind === 'exact' && (
          <time dateTime={rule.createdAt} className="text-xs text-muted-foreground tabular-nums">
            {t('rules.madeOn', {
              at: new Date(rule.createdAt).toLocaleString(i18n.language, {
                dateStyle: 'medium',
                timeStyle: 'short',
              }),
            })}
          </time>
        )}
        {!rule.builtIn && (
          <span className="ml-auto flex gap-1">
            {!old && rule.kind !== 'exact' && (
              <IconButton label={t('rules.edit', { title })} onClick={() => setEditing(true)}>
                <Pencil aria-hidden />
              </IconButton>
            )}
            <IconButton
              label={t('rules.remove', { title })}
              onClick={() => void run('rules.remove', { ruleId: rule.id })}
            >
              <Trash2 aria-hidden />
            </IconButton>
          </span>
        )}
      </div>
    </li>
  );
}

/** A rule a person proposed: it does nothing until you accept it. */
function SuggestedRule({ rule }: { rule: RuleView }) {
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const texts = useInjection(WrittenOutTexts);
  const title = texts.writtenOut(rule.title);
  return (
    <li className="flex flex-col gap-2 rounded-lg border border-warning/50 bg-warning/10 p-4">
      <p className="text-xs font-medium text-muted-foreground">
        {t('rules.suggested', { name: rule.proposedBy?.name ?? t('rules.colleague') })}
      </p>
      <h3 className="font-medium">{title}</h3>
      <p className="whitespace-pre-wrap text-sm">{texts.writtenOut(rule.text)}</p>
      <div className="flex flex-wrap items-center gap-2">
        <RuleScope rule={rule} />
        <span className="ml-auto flex gap-2">
          <Button
            size="sm"
            variant="outline"
            aria-label={t('rules.dismissRule', { title })}
            onClick={() => void run('rules.remove', { ruleId: rule.id })}
          >
            <X />
            {t('rules.dismiss')}
          </Button>
          <Button
            size="sm"
            aria-label={t('rules.acceptRule', { title })}
            onClick={() => void run('rules.accept', { ruleId: rule.id })}
          >
            <Check />
            {t('rules.accept')}
          </Button>
        </span>
      </div>
    </li>
  );
}

/** The rules that reach a floor: those for every floor and its own, in three kinds, with the proposed ones on top. */
export function RulesTab({ floor }: { floor: FloorView }) {
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const [adding, setAdding] = useState<RuleKind | undefined>(undefined);
  const here = snapshot.rules.filter(
    (rule) => rule.floorId === undefined || rule.floorId === floor.id,
  );
  const suggested = here.filter((rule) => rule.suggested);
  const { openDialog } = useDialogs();
  // A link may ask for one section (`?section=check`, from "Add checks"): the page opens scrolled to it.
  const [params] = useSearchParams();
  const wanted = params.get('section');
  const target = useRef<HTMLElement>(null);
  useEffect(() => {
    if (wanted) target.current?.scrollIntoView?.({ block: 'start' });
  }, [wanted]);
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <Button
          className="self-start"
          onClick={() => openDialog({ kind: 'workshop', workshopKind: 'rule' })}
        >
          <Sparkles />
          {t('workshops.write')}
        </Button>
        <WorkshopsList kind="rule" />
      </div>
      {suggested.length > 0 && (
        <ul className="flex flex-col gap-3" aria-label={t('rules.suggestedList')}>
          {suggested.map((rule) => (
            <SuggestedRule key={rule.id} rule={rule} />
          ))}
        </ul>
      )}
      {SECTIONS.map((section) => {
        // What “Always” keeps sits with the allowed requests you type.
        const rules = here.filter(
          (rule) =>
            (rule.kind === 'exact' ? 'allow' : rule.kind) === section.kind && !rule.suggested,
        );
        return (
          <section
            key={section.kind}
            ref={section.kind === wanted ? target : undefined}
            aria-labelledby={`rules-${section.kind}`}
            className="flex flex-col gap-3"
          >
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-48 flex-1">
                <h2 id={`rules-${section.kind}`} className="text-base font-semibold">
                  {t(section.label)}{' '}
                  <span className="font-normal text-muted-foreground">· {t(section.tag)}</span>
                </h2>
                <p className="text-sm text-muted-foreground">{t(section.hint)}</p>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setAdding(section.kind)}
                disabled={adding === section.kind}
              >
                <Plus />
                {t(section.add)}
              </Button>
            </div>
            {adding === section.kind && (
              <RuleForm kind={section.kind} floor={floor} onDone={() => setAdding(undefined)} />
            )}
            {rules.length > 0 ? (
              <ul className="flex flex-col gap-2">
                {rules.map((rule) => (
                  <RuleItem key={rule.id} rule={rule} floor={floor} />
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">{t('rules.noneOfKind')}</p>
            )}
          </section>
        );
      })}
    </div>
  );
}
