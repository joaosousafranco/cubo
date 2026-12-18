import type { FloorView } from '@cubo/contract/contract/OfficeSnapshot';
import {
  ACTION_KINDS,
  type ActionKind,
  AUTONOMY_LEVELS,
  AUTONOMY_PRESETS,
  Autonomy,
  type AutonomyLevel,
  type FloorAutonomy,
  GIT_ACTION_KINDS,
} from '@cubo/contract/kernel/Autonomy';
import { useInjection } from '@jsfsi-core/ts-react';
import { useTranslation } from 'react-i18next';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';

import { useSnapshot } from '../../app/OfficeHooks';
import { Segmented, SegmentedItem } from '../../components/primitives/segmented';
import { Switch } from '../../components/primitives/switch';

const isLevel = (value: string): value is AutonomyLevel =>
  AUTONOMY_LEVELS.some((level) => level === value);

/**
 * A floor's autonomy dial: a preset, or a level per kind of action (ask, tell me, go ahead), and whether people show their
 * plan before starting. Commit and pull request rows exist on git floors only.
 */
export function AutonomyTab({ floor }: { floor: FloorView }) {
  const autonomy = useInjection(Autonomy);
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const snapshot = useSnapshot();
  const dial: FloorAutonomy =
    floor.autonomy ?? autonomy.autonomyOfRunMode(snapshot.settings.defaultRunMode);
  const kinds = ACTION_KINDS.filter((kind) => floor.git || !GIT_ACTION_KINDS.includes(kind));
  const set = (changes: Partial<FloorAutonomy>) => {
    const next = { ...dial, ...changes };
    void run('floors.setAutonomy', {
      floorId: floor.id,
      preset: next.preset,
      ...(next.preset === 'custom' ? { levels: next.levels } : {}),
      planFirst: next.planFirst,
    });
  };
  const setLevel = (kind: ActionKind, level: AutonomyLevel) =>
    set({ preset: 'custom', levels: { ...dial.levels, [kind]: level } });

  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="autonomy-preset" className="flex flex-col gap-2">
        <h2 id="autonomy-preset" className="text-base font-semibold">
          {t('autonomy.preset')}
        </h2>
        <Segmented
          type="single"
          aria-labelledby="autonomy-preset"
          value={dial.preset}
          onValueChange={(value) => {
            const preset = AUTONOMY_PRESETS.find((each) => each === value);
            if (preset) set({ preset });
          }}
        >
          {AUTONOMY_PRESETS.map((preset) => (
            <SegmentedItem key={preset} value={preset}>
              {t(`autonomy.${preset}`)}
            </SegmentedItem>
          ))}
          <SegmentedItem value="custom" disabled={dial.preset !== 'custom'}>
            {t('autonomy.custom')}
          </SegmentedItem>
        </Segmented>
        <p className="text-sm text-muted-foreground">{t(`autonomy.${dial.preset}Hint`)}</p>
        {!floor.autonomy && (
          <p className="text-sm text-muted-foreground">
            {t('autonomy.officeDefault', { preset: t(`autonomy.${dial.preset}`) })}
          </p>
        )}
      </section>

      <section aria-labelledby="autonomy-kinds" className="flex flex-col gap-2">
        <h2 id="autonomy-kinds" className="text-base font-semibold">
          {t('autonomy.kind')}
        </h2>
        <p className="text-sm text-muted-foreground">
          {t('autonomy.ask')}: {t('autonomy.askHint')} {t('autonomy.tell')}:{' '}
          {t('autonomy.tellHint')} {t('autonomy.go')}: {t('autonomy.goHint')}
        </p>
        <ul className="divide-y rounded-lg border bg-card">
          {kinds.map((kind) => (
            <li key={kind} className="flex flex-wrap items-center gap-2 px-4 py-2.5">
              <span id={`autonomy-${kind}`} className="min-w-48 flex-1 text-sm">
                {t(`autonomy.kinds.${kind}`)}
              </span>
              <Segmented
                type="single"
                aria-labelledby={`autonomy-${kind}`}
                value={dial.levels[kind]}
                onValueChange={(value) => isLevel(value) && setLevel(kind, value)}
              >
                {AUTONOMY_LEVELS.map((level) => (
                  <SegmentedItem key={level} value={level}>
                    {t(`autonomy.${level}`)}
                  </SegmentedItem>
                ))}
              </Segmented>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">
          {floor.git
            ? t('autonomy.shapeAlwaysAsks')
            : `${t('autonomy.gitOnly')} ${t('autonomy.shapeAlwaysAsks')}`}
        </p>
      </section>

      <label className="flex items-start gap-3 rounded-lg border bg-card p-4">
        <Switch
          className="mt-0.5"
          checked={dial.planFirst}
          aria-label={t('autonomy.planFirst')}
          onCheckedChange={(planFirst) => set({ planFirst })}
        />
        <span className="flex flex-col gap-0.5">
          <span className="text-sm font-medium">{t('autonomy.planFirst')}</span>
          <span className="text-sm text-muted-foreground">{t('autonomy.planFirstHint')}</span>
        </span>
      </label>
    </div>
  );
}
