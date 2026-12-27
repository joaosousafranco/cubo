import type { InstallPlanView, ToolProposalView } from '@cubo/contract/kernel/ToolsForScripts';
import type { Result } from '@jsfsi-core/ts-crossplatform';
import { useInjection } from '@jsfsi-core/ts-react';
import { AlertTriangle, Check, Copy, PackagePlus, ShieldCheck } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { OfficeFailure } from '../../../domain/models/OfficeFailure';
import { PlainTexts } from '../../../domain/models/PlainTexts';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { failureMessage } from '../failures/failureMessage';
import { Badge } from '../primitives/badge';
import { Button } from '../primitives/button';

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
          {plan.publisherVerified && (
            <span className="flex items-center gap-1 text-xs text-muted-foreground">
              <ShieldCheck aria-hidden className="size-3" />
              {t('toolProposals.publisherVerified')}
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
 * whether Cubo knows the tool. What the agent and the package manager wrote is in two labelled boxes of plain text. A plan the
 * person runs themselves shows *Copy command*; any other is approved here, and the office installs it in a later version.
 */
export function ToolProposalCard({ proposal }: { proposal: ToolProposalView }) {
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const texts = useInjection(PlainTexts);
  const [deciding, setDeciding] = useState(false);
  const [refusal, setRefusal] = useState<OfficeFailure | undefined>(undefined);
  const { plan } = proposal;
  // A note that nothing here can install has no plan to approve, and waits to be cleared.
  const pending = proposal.state === 'pending' && plan !== undefined;
  const waiting = pending || proposal.state === 'cannot-install';

  const decide = async (send: () => Promise<Result<unknown, OfficeFailure>>) => {
    setDeciding(true);
    setRefusal(undefined);
    const [, refused] = await send();
    if (!refused) return;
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
          {plan.elevation === 'you-run-it' && (
            <>
              <p className="text-sm">{t('toolProposals.elevationYouRunIt')}</p>
              <p className="text-sm">{t('toolProposals.youRunIt')}</p>
            </>
          )}
        </>
      )}
      <SaidBox label={t('toolProposals.agentSays')} rows={agentRows} />
      <SaidBox label={t('toolProposals.managerSays')} rows={managerRows} />
      <Outcome proposal={proposal} />
      {refusal && (
        <p role="alert" className="text-sm text-destructive">
          {failureMessage(refusal.view, t)}
        </p>
      )}
      {waiting && (
        <div className="flex flex-wrap items-center gap-2">
          {pending &&
            (plan.elevation === 'you-run-it' ? (
              <CopyCommand command={plan.command} />
            ) : (
              <Button
                size="sm"
                disabled={deciding}
                onClick={() =>
                  void decide(() =>
                    run('toolProposals.approve', { proposalId: proposal.id, digest: plan.digest }),
                  )
                }
              >
                <Check aria-hidden />
                {t('toolProposals.approve')}
              </Button>
            ))}
          <Button
            size="sm"
            variant="outline"
            disabled={deciding}
            onClick={() =>
              void decide(() => run('toolProposals.skip', { proposalId: proposal.id }))
            }
          >
            {t('toolProposals.skip')}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={deciding}
            onClick={() =>
              void decide(() => run('toolProposals.decline', { proposalId: proposal.id }))
            }
          >
            {t('toolProposals.decline')}
          </Button>
        </div>
      )}
    </section>
  );
}

/** Where a proposal that is not pending stands, in words. A pending one says nothing: it shows its choices. */
function Outcome({ proposal }: { proposal: ToolProposalView }) {
  const { t } = useTranslation();
  const texts = useInjection(PlainTexts);
  const { state, cannotInstall } = proposal;
  if (state === 'pending') return null;
  if (state === 'cannot-install' && cannotInstall) {
    const ids = Object.entries(cannotInstall.ids)
      .map(([manager, id]) => `${manager}: ${texts.clean(id)}`)
      .join(', ');
    return (
      <>
        <p role="status" className="text-sm">
          {t('toolProposals.cannotInstall', { message: texts.clean(cannotInstall.message) })}
        </p>
        {ids && (
          <p className="text-xs text-muted-foreground">
            {t('toolProposals.cannotInstallIds', { ids })}
          </p>
        )}
      </>
    );
  }
  return (
    <p role="status" className="flex items-center gap-1 text-sm text-muted-foreground">
      {state === 'approved' ? t('toolProposals.approved') : t(`toolProposals.state.${state}`)}
    </p>
  );
}
