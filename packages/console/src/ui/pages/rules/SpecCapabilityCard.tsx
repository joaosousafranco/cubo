import {
  MAX_REQUIREMENTS,
  type SpecCapabilityView,
  type SpecRequirement,
} from '@cubo/contract/kernel/Spec';
import { Check, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { IconButton } from '../../components/IconButton';
import { Button } from '../../components/primitives/button';
import { SpecCapabilityForm } from './SpecCapabilityForm';
import { SpecFailure } from './SpecFailure';
import { SpecRequirementForm } from './SpecRequirementForm';
import { useSpecCommand } from './useSpecCommand';

/** Where a capability came from, in the reader's words. */
function useSourceText(): (capability: SpecCapabilityView) => string {
  const { t } = useTranslation();
  return ({ source }) => {
    switch (source.kind) {
      case 'you':
        return t('spec.fromYou');
      case 'interview':
        return t('spec.fromInterview');
      case 'task':
        return t('spec.fromTask', { task: source.title });
    }
  };
}

/**
 * One requirement of a capability: its title, what must be true and its scenarios; edited in place, or removed after
 * asking. A refused removal shows on the requirement, never in its edit form.
 */
function SpecRequirementItem({
  capabilityId,
  requirement,
}: {
  capabilityId: string;
  requirement: SpecRequirement;
}) {
  const { t } = useTranslation();
  const edit = useSpecCommand();
  const removal = useSpecCommand();
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);

  if (editing) {
    return (
      <li>
        <SpecRequirementForm
          requirement={requirement}
          label={t('spec.editRequirement')}
          failure={edit.failure}
          onSave={(input) =>
            edit.send('spec.updateRequirement', {
              capabilityId,
              requirementId: requirement.id,
              ...input,
            })
          }
          onDone={() => {
            edit.clear();
            setEditing(false);
          }}
        />
      </li>
    );
  }

  const startEditing = () => {
    removal.clear();
    setConfirming(false);
    setEditing(true);
  };

  const remove = () => {
    setConfirming(false);
    void removal.send('spec.removeRequirement', { capabilityId, requirementId: requirement.id });
  };

  return (
    <li aria-label={requirement.title} className="flex flex-col gap-1 rounded-md border px-3 py-2">
      <div className="flex items-start gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <p className="text-sm font-medium">{requirement.title}</p>
          <p className="text-sm text-muted-foreground">{requirement.statement}</p>
        </div>
        <IconButton label={t('spec.editRequirement')} onClick={startEditing}>
          <Pencil aria-hidden />
        </IconButton>
        <IconButton label={t('spec.removeRequirement')} onClick={() => setConfirming(true)}>
          <Trash2 aria-hidden />
        </IconButton>
      </div>
      {requirement.scenarios.length > 0 && (
        <ul className="flex flex-col gap-1">
          {requirement.scenarios.map((scenario) => (
            <li key={scenario.id} className="rounded bg-muted px-2 py-1 text-xs">
              <span className="font-medium">{t('spec.whenLabel')}</span> {scenario.when}{' '}
              <span className="font-medium">{t('spec.thenLabel')}</span> {scenario.then}
            </li>
          ))}
        </ul>
      )}
      <SpecFailure message={removal.failure} />
      {confirming && (
        <fieldset className="flex flex-wrap items-center gap-2 text-sm">
          <span className="flex-1">{t('spec.confirmRemoveRequirement')}</span>
          <Button size="sm" variant="outline" onClick={() => setConfirming(false)}>
            {t('dialogs.cancel')}
          </Button>
          <Button size="sm" variant="destructive" onClick={remove}>
            {t('spec.remove')}
          </Button>
        </fieldset>
      )}
    </li>
  );
}

/**
 * One capability of a floor's spec: what it does, where it came from and its requirements with their scenarios. A
 * proposal is kept, edited or dropped; a kept one edited or removed (after asking).
 */
export function SpecCapabilityCard({ capability }: { capability: SpecCapabilityView }) {
  const { t } = useTranslation();
  const sourceText = useSourceText();
  const actions = useSpecCommand();
  const edit = useSpecCommand();
  const add = useSpecCommand();
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const capabilityId = capability.id;

  if (editing) {
    return (
      <li>
        <SpecCapabilityForm
          capability={capability}
          label={t('spec.editCapability')}
          failure={edit.failure}
          onSave={(input) => edit.send('spec.updateCapability', { capabilityId, ...input })}
          onDone={() => {
            edit.clear();
            setEditing(false);
          }}
        />
      </li>
    );
  }

  const remove = () => void actions.send('spec.removeCapability', { capabilityId });

  return (
    <li
      aria-label={capability.name}
      className="flex flex-col gap-2 rounded-lg border bg-card px-4 py-3"
    >
      <div className="flex flex-col gap-0.5">
        <h3 className="text-sm font-medium">{capability.name}</h3>
        {capability.description && <p className="text-sm">{capability.description}</p>}
        <p className="text-xs text-muted-foreground">{sourceText(capability)}</p>
      </div>
      <section aria-label={t('spec.requirements')} className="flex flex-col gap-2">
        {capability.requirements.length === 0 && !adding ? (
          <p className="text-xs text-muted-foreground">{t('spec.noRequirements')}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {capability.requirements.map((requirement) => (
              <SpecRequirementItem
                key={requirement.id}
                capabilityId={capabilityId}
                requirement={requirement}
              />
            ))}
          </ul>
        )}
        {adding ? (
          <SpecRequirementForm
            label={t('spec.addRequirement')}
            failure={add.failure}
            onSave={(input) => add.send('spec.addRequirement', { capabilityId, ...input })}
            onDone={() => {
              add.clear();
              setAdding(false);
            }}
          />
        ) : (
          <Button
            size="sm"
            variant="outline"
            className="self-start"
            disabled={capability.requirements.length >= MAX_REQUIREMENTS}
            onClick={() => setAdding(true)}
          >
            <Plus aria-hidden />
            {t('spec.addRequirement')}
          </Button>
        )}
      </section>
      <SpecFailure message={actions.failure} />
      {confirming ? (
        <fieldset className="flex flex-wrap items-center gap-2 text-sm">
          <span className="flex-1">{t('spec.confirmRemove')}</span>
          <Button size="sm" variant="outline" onClick={() => setConfirming(false)}>
            {t('dialogs.cancel')}
          </Button>
          <Button size="sm" variant="destructive" onClick={remove}>
            {t('spec.remove')}
          </Button>
        </fieldset>
      ) : (
        <div className="flex flex-wrap items-center gap-1">
          {!capability.kept && (
            <Button size="sm" onClick={() => void actions.send('spec.keep', { capabilityId })}>
              <Check aria-hidden />
              {t('spec.keep')}
            </Button>
          )}
          <IconButton label={t('spec.editCapability')} onClick={() => setEditing(true)}>
            <Pencil aria-hidden />
          </IconButton>
          {capability.kept ? (
            <IconButton label={t('spec.removeCapability')} onClick={() => setConfirming(true)}>
              <Trash2 aria-hidden />
            </IconButton>
          ) : (
            <IconButton label={t('spec.drop')} onClick={remove}>
              <Trash2 aria-hidden />
            </IconButton>
          )}
        </div>
      )}
    </li>
  );
}
