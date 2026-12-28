import type { FloorView, RuleView } from '@cubo/contract/contract/OfficeSnapshot';
import type { SentenceOutcome } from '@cubo/contract/kernel/Rules';
import { WrittenOutTexts } from '@cubo/contract/kernel/WrittenOutTexts';
import { useInjection } from '@jsfsi-core/ts-react';
import { Plus, Trash2 } from 'lucide-react';
import { type FormEvent, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { MAX_SENTENCE, MIN_SENTENCE, SentenceRules } from '../../../domain/models/SentenceRules';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useSnapshot } from '../../app/OfficeHooks';
import { oneLine } from '../../components/drawer/cutText';
import { IconButton } from '../../components/IconButton';
import { Badge } from '../../components/primitives/badge';
import { Button } from '../../components/primitives/button';
import { Input } from '../../components/primitives/input';
import { Switch } from '../../components/primitives/switch';
import { Quoted } from '../../components/rules/Quoted';
import { OutcomePicker } from './OutcomePicker';
import { RuleScope } from './RuleScope';
import { RuleScopeFields } from './RuleScopeFields';

/** Each example with what its own words say the rule does. */
const EXAMPLES = [
  { key: 'sentenceRules.example.email', outcome: 'ask' },
  { key: 'sentenceRules.example.delete', outcome: 'block' },
  { key: 'sentenceRules.example.publish', outcome: 'ask' },
  { key: 'sentenceRules.example.money', outcome: 'ask' },
] as const;

const PROBLEMS = {
  short: 'sentenceRules.tooShort',
  long: 'sentenceRules.tooLong',
} as const;

/** A rule's sentence as the name of its controls. */
function useRuleName(): (rule: RuleView) => string {
  const texts = useInjection(WrittenOutTexts);
  return (rule) => texts.quotable(oneLine(rule.text));
}

function RemoveRule({ rule }: { rule: RuleView }) {
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const name = useRuleName();
  return (
    <IconButton
      label={t('rules.remove', { title: name(rule) })}
      onClick={() => void run('rules.remove', { ruleId: rule.id })}
    >
      <Trash2 aria-hidden />
    </IconButton>
  );
}

function SentenceRule({ rule }: { rule: RuleView }) {
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const name = useRuleName()(rule);
  return (
    <li
      className={`flex flex-col gap-2 rounded-lg border bg-card p-4 ${rule.off ? 'opacity-60' : ''}`}
    >
      <div className="flex flex-wrap items-start gap-2">
        <p className="min-w-40 flex-1 text-sm">
          <Quoted text={rule.text} />
        </p>
        <Switch
          checked={!rule.off}
          aria-label={t('rules.on', { title: name })}
          onCheckedChange={(on) => void run('rules.update', { ruleId: rule.id, off: !on })}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <OutcomePicker
          label={t('sentenceRules.outcomeOf', { rule: name })}
          value={rule.outcome ?? 'ask'}
          onChange={(outcome) => void run('rules.update', { ruleId: rule.id, outcome })}
        />
        <RuleScope rule={rule} />
        <span className="ml-auto">
          <RemoveRule rule={rule} />
        </span>
      </div>
    </li>
  );
}

function SentenceRuleForm({ floor }: { floor: FloorView }) {
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const rules = useInjection(SentenceRules);
  const [text, setText] = useState('');
  const [outcome, setOutcome] = useState<SentenceOutcome>('ask');
  const [scope, setScope] = useState({ everyFloor: false, agentTypeId: '' });
  const [problem, setProblem] = useState<keyof typeof PROBLEMS>();
  const [saving, setSaving] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const error = useId();

  const write = (sentence: string) => {
    setText(sentence);
    setProblem(undefined);
  };

  const add = async (event: FormEvent) => {
    event.preventDefault();
    const found = rules.problem(text);
    setProblem(found);
    if (found) return input.current?.focus();
    setSaving(true);
    const [, failure] = await run('rules.add', {
      kind: 'sentence',
      // The office names the rule after its sentence.
      title: '',
      text: text.trim(),
      outcome,
      ...(scope.everyFloor ? {} : { floorId: floor.id }),
      ...(scope.agentTypeId ? { agentTypeId: scope.agentTypeId } : {}),
    });
    setSaving(false);
    if (!failure) setText('');
  };

  return (
    <form
      onSubmit={add}
      aria-label={t('sentenceRules.add')}
      className="flex flex-col gap-3 rounded-lg border bg-card p-4"
    >
      <Input
        ref={input}
        aria-label={t('sentenceRules.rule')}
        aria-invalid={problem ? true : undefined}
        aria-describedby={problem ? error : undefined}
        placeholder={t('sentenceRules.placeholder')}
        value={text}
        onChange={(event) => write(event.target.value)}
      />
      {problem && (
        <p id={error} role="alert" className="text-sm text-destructive">
          {t(PROBLEMS[problem], { min: MIN_SENTENCE, max: MAX_SENTENCE })}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted-foreground">{t('sentenceRules.examples')}</span>
        {EXAMPLES.map(({ key, outcome: said }) => (
          <Button
            key={key}
            type="button"
            size="sm"
            variant="outline"
            className="h-auto min-h-8 max-w-full py-1 text-left text-xs font-normal whitespace-normal"
            onClick={() => {
              write(t(key));
              setOutcome(said);
              input.current?.focus();
            }}
          >
            {t(key)}
          </Button>
        ))}
      </div>
      <RuleScopeFields
        floor={floor}
        {...scope}
        onChange={(changes) => setScope((now) => ({ ...now, ...changes }))}
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <OutcomePicker label={t('sentenceRules.outcome')} value={outcome} onChange={setOutcome} />
        <Button type="submit" size="sm" disabled={saving}>
          <Plus />
          {t('sentenceRules.addButton')}
        </Button>
      </div>
    </form>
  );
}

/** Rules a rules file holds that the office does not check: there to be removed, and nothing else. */
function NotInForce({ kept }: { kept: readonly RuleView[] }) {
  const { t } = useTranslation();
  if (kept.length === 0) return null;
  return (
    <section aria-labelledby="rules-sentence" className="flex flex-col gap-3">
      <div>
        <h2 id="rules-sentence" className="text-base font-semibold">
          {t('sentenceRules.heading')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('sentenceRules.notInForceHint')}</p>
      </div>
      <ul className="flex flex-col gap-2">
        {kept.map((rule) => (
          <li key={rule.id} className="flex flex-wrap items-center gap-2 rounded-lg border p-4">
            <p className="min-w-40 flex-1 text-sm">
              <Quoted text={rule.text} />
            </p>
            <Badge variant="outline">{t('sentenceRules.notInForce')}</Badge>
            <RemoveRule rule={rule} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The rules of a floor written in your own words, which a reviewer reads each request against. */
export function SentenceRulesSection({ floor }: { floor: FloorView }) {
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const rules = useInjection(SentenceRules);
  const here = snapshot.rules.filter(
    (rule) => rule.kind === 'sentence' && (rule.floorId === undefined || rule.floorId === floor.id),
  );
  if (!rules.inForce(snapshot)) return <NotInForce kept={here} />;
  const kept = here.filter((rule) => !rule.suggested);
  return (
    <section aria-labelledby="rules-sentence" className="flex flex-col gap-3">
      <div>
        <h2 id="rules-sentence" className="text-base font-semibold">
          {t('sentenceRules.heading')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('sentenceRules.hint')}</p>
        <p className="text-sm text-muted-foreground">{t('sentenceRules.notABoundary')}</p>
      </div>
      {rules.unseen(snapshot, floor) && (
        <p role="note" className="rounded-lg border border-warning/50 bg-warning/10 p-3 text-sm">
          {t('sentenceRules.unseen')}
        </p>
      )}
      <SentenceRuleForm key={floor.id} floor={floor} />
      {kept.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {kept.map((rule) => (
            <SentenceRule key={rule.id} rule={rule} />
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{t('sentenceRules.empty')}</p>
      )}
    </section>
  );
}
