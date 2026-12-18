import type { HarnessView } from '@cubo/contract/contract/OfficeSnapshot';
import { Compaction, type HarnessCompaction } from '@cubo/contract/kernel/Compaction';
import { useInjection } from '@jsfsi-core/ts-react';
import { useTranslation } from 'react-i18next';

import { Input } from './primitives/input';
import { NativeSelect } from './primitives/select';

/** The harness's compaction as the form edits it: a mode and, for a named command, its name as typed. */
export type CompactionChoice = {
  readonly mode: HarnessCompaction['mode'];
  readonly command: string;
};

export function compactionChoice(harness: HarnessView): CompactionChoice {
  const setting = harness.compaction ?? { mode: 'auto' };
  return { mode: setting.mode, command: setting.mode === 'command' ? setting.command : '' };
}

export function compactionOf(choice: CompactionChoice): HarnessCompaction {
  return choice.mode === 'command'
    ? { mode: 'command', command: choice.command }
    : { mode: choice.mode };
}

const MODES: readonly HarnessCompaction['mode'][] = ['auto', 'command', 'off'];

/** How the office compacts the harness's sessions: the command it advertises, one the user names, or none. */
export function HarnessCompactionField({
  harness,
  value,
  onChange,
}: {
  readonly harness: HarnessView;
  readonly value: CompactionChoice;
  readonly onChange: (value: CompactionChoice) => void;
}) {
  const compaction = useInjection(Compaction);
  const { t } = useTranslation();
  const detected = compaction.detectCompactCommand(harness.probe?.commands ?? []);
  return (
    <fieldset className="flex flex-col gap-2">
      <label htmlFor="harness-compaction" className="text-sm font-medium">
        {t('harnesses.compaction.label')}
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <NativeSelect
          id="harness-compaction"
          value={value.mode}
          onChange={(event) => onChange({ ...value, mode: MODES[event.target.selectedIndex]! })}
          className="w-44"
        >
          {MODES.map((mode) => (
            <option key={mode} value={mode}>
              {t(`harnesses.compaction.mode.${mode}`)}
            </option>
          ))}
        </NativeSelect>
        <label htmlFor="harness-compact-command" className="sr-only">
          {t('harnesses.compaction.command')}
        </label>
        <Input
          id="harness-compact-command"
          value={value.command}
          disabled={value.mode !== 'command'}
          onChange={(event) => onChange({ ...value, command: event.target.value })}
          className="w-40 font-mono text-xs"
          placeholder="compact"
        />
      </div>
      <p className="text-xs text-muted-foreground">
        {detected
          ? t('harnesses.compaction.detected', { command: detected })
          : t('harnesses.compaction.none')}
      </p>
    </fieldset>
  );
}
