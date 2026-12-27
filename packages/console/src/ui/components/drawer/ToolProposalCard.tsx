import type { InstallPlanView, ToolProposalView } from '@cubo/contract/kernel/ToolsForScripts';
import { useInjection } from '@jsfsi-core/ts-react';
import { AlertTriangle, Check, Copy, PackagePlus, ShieldCheck } from 'lucide-react';
import { type ReactNode, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { OfficeFailure } from '../../../domain/models/OfficeFailure';
import { PlainTexts } from '../../../domain/models/PlainTexts';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { failureMessage } from '../failures/failureMessage';
import { Badge } from '../primitives/badge';
import { Button } from '../primitives/button';
import { cn } from '../primitives/utils';

/** What the person decides on a card: what is installed, for this task only, or no for the floor. */
export type Decided = 'skipped' | 'declined';

const MANAGER_FIELDS = ['homepage', 'description', 'publisher', 'origin', 'tap'] as const;

/** A box of words someone else wrote, labelled as theirs. Its text is drawn as text, and no badge of Cubo's goes in it. */
function SaidBox({ label, rows }: { label: string; rows: readonly (readonly [string, string])[] }) {
  if (rows.length === 0) return null;
  return (
    <fieldset className="flex min-w-0 flex-col gap-1 rounded-md border border-dashed bg-muted/40 px-3 py-2 text-sm">
      <legend className="px-1 text-xs font-medium text-muted-foreground">{label}</legend>
      {rows.map(([name, text]) => (
        <p key={name} className="flex flex-col whitespace-pre-wrap break-words">
          <span className="text-xs text-muted-foreground">{name}</span>
          <span>{text}</span>
        </p>
      ))}
    </fieldset>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="break-words">{children}</dd>
    </div>
  );
}

/** The command to copy, for the person to run in their own terminal. */
function CopyCommand({ command }: { command: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const copy = () =>
    void navigator.clipboard.writeText(command).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  return (
    <Button size="sm" onClick={copy}>
      {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
      {copied ? t('toolProposals.copied') : t('toolProposals.copy')}
    </Button>
  );
}

function PlanFacts({ plan }: { plan: InstallPlanView }) {
  const { t } = useTranslation();
  const texts = useInjection(PlainTexts);
  const publisher = plan.publisher ? texts.clean(plan.publisher) : undefined;
  return (
    <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
      <Fact label={t('toolProposals.version')}>
        <span className="font-mono">{texts.clean(plan.version)}</span>
        {!plan.pinned && (
          <span className="block text-xs text-muted-foreground">
            {t('toolProposals.versionCurrent')}
          </span>
        )}
      </Fact>
      <Fact label={t('toolProposals.source')}>
        <span>{texts.clean(plan.source)}</span>
      </Fact>
      {publisher && (
        <Fact label={t('toolProposals.publisher')}>
          <span>{publisher}</span>
          {plan.publisherVerified ? (
            <span className="flex items-center gap-1 text-xs text-muted-foreground">
              <ShieldCheck aria-hidden className="size-3" />
              {t('toolProposals.publisherVerified')}
            </span>
          ) : (
            <span className="block text-xs text-muted-foreground">
              {t('toolProposals.publisherUnchecked')}
            </span>
          )}
        </Fact>
      )}
      <Fact label={t('toolProposals.scopeLabel')}>
        <span>
          {plan.scope === 'user' ? t('toolProposals.scopeUser') : t('toolProposals.scopeMachine')}
        </span>
      </Fact>
    </dl>
  );
}

/**
 * A tool an agent proposed, as the office built it: the command first, then the version, source, publisher and scope, and
 * whether Cubo knows the tool. What the agent and the package manager wrote is in two labelled boxes of plain text. The
 * office does not install yet, so a plan shows *Copy command* for the person to run; the choices left are to go on with
 * what is installed, which is also the answer after running the command, or to decline it. After one, focus goes to where
 * the proposal now stands, or `onDecided` puts it in the list that held the card.
 */
export function ToolProposalCard({
  proposal,
  onDecided,
}: {
  proposal: ToolProposalView;
  onDecided?: ((state: Decided) => void) | undefined;
}) {
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const texts = useInjection(PlainTexts);
  const [deciding, setDeciding] = useState(false);
  const [refusal, setRefusal] = useState<OfficeFailure | undefined>(undefined);
  const standing = useRef<HTMLDivElement>(null);
  const ranIt = useId();
  const { plan } = proposal;
  // A note that nothing here can install has no plan, and waits to be cleared.
  const pending = proposal.state === 'pending' && plan !== undefined;
  const waiting = pending || proposal.state === 'cannot-install';

  const decide = async (state: Decided) => {
    setDeciding(true);
    setRefusal(undefined);
    const [, refused] = await run(
      state === 'skipped' ? 'toolProposals.skip' : 'toolProposals.decline',
      { proposalId: proposal.id },
    );
    if (!refused) {
      if (onDecided) onDecided(state);
      else standing.current?.focus();
      return;
    }
    setDeciding(false);
    if (refused.view.name === 'ProposalRefusal') setRefusal(refused);
  };

  const agentRows = [
    [t('toolProposals.why'), texts.clean(proposal.why)],
    ...(proposal.instead
      ? [[t('toolProposals.instead'), texts.clean(proposal.instead)] as const]
      : []),
    ...(proposal.evidence
      ? [[t('toolProposals.evidence'), texts.clean(proposal.evidence)] as const]
      : []),
  ] as const;
  const managerRows = MANAGER_FIELDS.flatMap((field) => {
    const said = plan?.managerSays[field];
    return said ? [[t(`toolProposals.${field}`), texts.clean(said)] as const] : [];
  });

  return (
    <section
      aria-label={t('toolProposals.card', { tool: proposal.tool })}
      className="flex flex-col gap-2.5 rounded-lg border bg-card px-4 py-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <PackagePlus aria-hidden className="size-4 text-muted-foreground" />
        <span className="font-mono text-sm font-medium">{proposal.tool}</span>
        <Badge variant="outline" className="font-normal">
          {t('toolProposals.wantsToInstall')}
        </Badge>
        {plan?.known && <Badge variant="success">{t('toolProposals.known')}</Badge>}
        {plan && !plan.known && (
          <Badge variant="warning">
            <AlertTriangle aria-hidden />
            {t('toolProposals.unknown')}
          </Badge>
        )}
        {plan && plan.looksLike.length > 0 && (
          <Badge variant="warning">
            {t('toolProposals.looksLike', { names: plan.looksLike.join(', ') })}
          </Badge>
        )}
      </div>
      {plan && (
        <>
          <pre className="overflow-auto rounded-md bg-background p-2 font-mono text-xs whitespace-pre-wrap break-all">
            <code>{plan.command}</code>
          </pre>
          <PlanFacts plan={plan} />
          {plan.elevation === 'os-prompt' && (
            <p className="text-sm">{t('toolProposals.elevationOsPrompt')}</p>
          )}
          {pending && (
            <>
              <p className="text-sm">
                {plan.elevation === 'you-run-it'
                  ? t('toolProposals.elevationYouRunIt')
                  : t('toolProposals.notInstalling')}
              </p>
              <p className="text-sm">{t('toolProposals.youRunIt')}</p>
            </>
          )}
        </>
      )}
      <SaidBox label={t('toolProposals.agentSays')} rows={agentRows} />
      <SaidBox label={t('toolProposals.managerSays')} rows={managerRows} />
      {/* Always there, so what it comes to say is announced. */}
      <div
        ref={standing}
        role="status"
        tabIndex={-1}
        className={cn(
          'rounded-sm text-sm focus-visible:ring-2 focus-visible:ring-ring',
          proposal.state === 'pending' ? 'sr-only' : undefined,
        )}
      >
        <Standing proposal={proposal} />
      </div>
      <CannotInstallIds proposal={proposal} />
      {refusal && (
        <p role="alert" className="text-sm text-destructive">
          {failureMessage(refusal.view, t)}
        </p>
      )}
      {waiting && (
        <div className="flex flex-wrap items-center gap-2">
          {pending && <CopyCommand command={plan.command} />}
          <Button
            size="sm"
            variant="outline"
            disabled={deciding}
            aria-describedby={pending ? ranIt : undefined}
            onClick={() => void decide('skipped')}
          >
            {t('toolProposals.skip')}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={deciding}
            onClick={() => void decide('declined')}
          >
            {t('toolProposals.decline')}
          </Button>
          {pending && (
            <p id={ranIt} className="text-xs text-muted-foreground">
              {t('toolProposals.ranCommand')}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

/** Where a proposal that is not pending stands, in words. A pending one says nothing: it shows its choices. */
function Standing({ proposal }: { proposal: ToolProposalView }) {
  const { t } = useTranslation();
  const texts = useInjection(PlainTexts);
  const { state, cannotInstall } = proposal;
  if (state === 'pending') return null;
  if (state === 'cannot-install' && cannotInstall) {
    return t('toolProposals.cannotInstall', { message: texts.clean(cannotInstall.message) });
  }
  return (
    <span className="text-muted-foreground">
      {state === 'approved' ? t('toolProposals.approved') : t(`toolProposals.state.${state}`)}
    </span>
  );
}

/** The package ids of a tool the office cannot install here, for the person to install in their own way. */
function CannotInstallIds({ proposal }: { proposal: ToolProposalView }) {
  const { t } = useTranslation();
  const texts = useInjection(PlainTexts);
  const { state, cannotInstall } = proposal;
  if (state !== 'cannot-install' || !cannotInstall) return null;
  const ids = Object.entries(cannotInstall.ids)
    .map(([manager, id]) => `${manager}: ${texts.clean(id)}`)
    .join(', ');
  if (!ids) return null;
  return (
    <p className="text-xs text-muted-foreground">{t('toolProposals.cannotInstallIds', { ids })}</p>
  );
}
