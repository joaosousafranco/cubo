import type { HarnessView } from '@cubo/contract/contract/OfficeSnapshot';
import { useTranslation } from 'react-i18next';

/** How a harness starts its agent: the command line, or the adapter that ships with Cubo. */
export function HarnessLaunchLine({ harness }: { harness: HarnessView }) {
  const { t } = useTranslation();
  const line =
    harness.launch.kind === 'command'
      ? [harness.launch.command, ...harness.launch.args].join(' ')
      : harness.launch.entry;
  return (
    <code
      className="block rounded-md bg-muted px-2 py-1 font-mono text-xs wrap-anywhere"
      title={line}
    >
      {harness.launch.kind === 'bundled' ? t('harnesses.bundled') : line}
    </code>
  );
}
