import { PlainTexts } from '@cubo/contract/kernel/PlainTexts';
import type { ToolProposalView } from '@cubo/contract/kernel/ToolsForScripts';
import { useInjection } from '@jsfsi-core/ts-react';
import { useTranslation } from 'react-i18next';
import { cn } from '../primitives/utils';

/** Where an approved install stands, in words: it goes inside the card's live region, so each change is announced. */
export function ToolInstallStanding({ proposal }: { proposal: ToolProposalView }) {
  const { t, i18n } = useTranslation();
  const texts = useInjection(PlainTexts);
  const { state, install, approvalExpiresAt } = proposal;
  if (state === 'pending') return null;

  const approved = texts.clean(install?.approvedVersion ?? '');
  const installed = install?.installedVersion && texts.clean(install.installedVersion);
  const differs = installed && installed !== approved;
  const lines: string[] = [];

  if (state === 'approved') {
    lines.push(t('toolProposals.approved'));
    if (approvalExpiresAt) {
      const at = new Date(approvalExpiresAt).toLocaleString(i18n.language, {
        dateStyle: 'medium',
        timeStyle: 'short',
      });
      lines.push(t('toolProposals.expiresAt', { at }));
    }
  } else if (state === 'installing') {
    lines.push(t(install?.overdue ? 'toolProposals.overdue' : 'toolProposals.state.installing'));
  } else if (state === 'installed' && install) {
    if (install.unconfirmed) lines.push(t('toolProposals.unconfirmed'));
    else if (differs) lines.push(t('toolProposals.installedOther', { approved, installed }));
    else if (installed) lines.push(t('toolProposals.installedVersion', { installed }));
    else lines.push(t('toolProposals.installedUnknown'));
    if (install.restartPending) lines.push(t('toolProposals.restartPending'));
  } else if (install?.why === 'not-started' || install?.why === 'declined') {
    // Nothing ran, so no heading says that an install failed or an approval ran out.
    lines.push(t(`toolProposals.end.${install.why}`));
  } else {
    const why = install?.why;
    lines.push(
      why === 'still-running' ? t('toolProposals.stillRunning') : t(`toolProposals.state.${state}`),
    );
    if (why) lines.push(t(`toolProposals.end.${why}`));
    if (why === 'other-version' && installed) {
      lines.push(t('toolProposals.approvedInstalled', { approved, installed }));
    } else if (installed) {
      lines.push(t('toolProposals.recorded', { installed }));
    }
  }

  // The first line is where the install stands: it must not read as a footnote under the plan.
  const tone = state === 'failed' || state === 'cancelled' ? 'text-destructive' : 'text-foreground';
  return lines.map((line, at) => (
    <span
      key={line}
      className={cn('block', at === 0 ? ['font-medium', tone] : 'text-muted-foreground')}
    >
      {line}
    </span>
  ));
}

/**
 * The end of what the installer printed, in a box marked as its own words: drawn as a text node, so it is never markup, a
 * link or one of Cubo's badges. Outside the live region, so it is read when the person goes to it.
 */
export function InstallerWords({ proposal }: { proposal: ToolProposalView }) {
  const { t } = useTranslation();
  const texts = useInjection(PlainTexts);
  const detail = texts.clean(proposal.install?.detail ?? '');
  if (!detail || proposal.state === 'installed') return null;
  return (
    <fieldset className="min-w-0 rounded-md border border-dashed bg-muted/40 px-3 py-2">
      <legend className="px-1 text-xs font-medium text-muted-foreground">
        {t('toolProposals.installerSays')}
      </legend>
      <p className="whitespace-pre-wrap break-words font-mono text-xs">{detail}</p>
    </fieldset>
  );
}
