import { PlainTexts } from '@cubo/contract/kernel/PlainTexts';
import type { InstallPlanView, ToolProposalView } from '@cubo/contract/kernel/ToolsForScripts';
import { useInjection } from '@jsfsi-core/ts-react';
import { AlertTriangle, Check, Copy, Download, PackagePlus, ShieldCheck } from 'lucide-react';
import { type ReactNode, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { OfficeFailure } from '../../../domain/models/OfficeFailure';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useSnapshot } from '../../app/OfficeHooks';
import { failureMessage } from '../failures/failureMessage';
import { usePairingPrompt } from '../pairing/usePairingPrompt';
import { Badge } from '../primitives/badge';
import { Button } from '../primitives/button';
import { cn } from '../primitives/utils';
import { singlePress } from './singlePress';
import { InstallerWords, ToolInstallStanding } from './ToolInstallReport';

/** What the person decides on a card: what is installed, for this task only, or no for the floor. */
export type Decided = 'skipped' | 'declined';

const MANAGER_FIELDS = ['homepage', 'description', 'publisher', 'origin', 'tap'] as const;

/** A button that waits for the office's answer stays focusable, so focus is not lost when it says no. */
const BUSY = 'aria-disabled:cursor-default aria-disabled:opacity-50';

/** The states an approval ended in without installing: the person may approve again, or dismiss the card. */
const ENDED: readonly ToolProposalView['state'][] = ['failed', 'cancelled', 'expired'];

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
 * The plan as the office built it, with what the person should know before it runs: by the office, after they approve
 * it, or by themselves.
 */
function Plan({
  plan,
  offered,
  copies,
  underWay,
}: {
  plan: InstallPlanView;
  offered: boolean;
  copies: boolean;
  underWay: boolean;
}) {
  const { t } = useTranslation();
  const prompts = plan.elevation === 'os-prompt';
  return (
    <>
      <pre className="overflow-auto rounded-md bg-background p-2 font-mono text-xs whitespace-pre-wrap break-all">
        <code>{plan.command}</code>
      </pre>
      <PlanFacts plan={plan} />
      {prompts && <p className="text-sm">{t('toolProposals.elevationOsPrompt')}</p>}
      {/* The Linux password window names the system's installer program, not the tool. */}
      {prompts && plan.method === 'apt' && (offered || underWay) && (
        <p className="rounded-md border border-warning/50 bg-warning/10 px-3 py-2 text-sm">
          {t('toolProposals.passwordWindow')}
        </p>
      )}
      {(offered || copies || underWay) && (
        <p className="text-sm">{t('toolProposals.morePackages')}</p>
      )}
      {copies && (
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
  );
}

/**
 * A tool an agent proposed, as the office built it: the command first, then the version, source, publisher and scope, and
 * whether Cubo knows the tool. What the agent, the package manager and the installer wrote is in labelled boxes of plain
 * text. Where the office offers it, *Approve install* sends the digest of the plan on screen; elsewhere the person copies
 * the command and runs it. After a choice, focus goes to where the proposal now stands, or `onDecided` and `onApproved`
 * put it in the list that held the card.
 */
export function ToolProposalCard({
  proposal,
  onDecided,
  onApproved,
  onCleared,
}: {
  proposal: ToolProposalView;
  onDecided?: ((state: Decided) => void) | undefined;
  onApproved?: (() => void) | undefined;
  /** A replaced proposal was removed, so a list that loses the card can say so. */
  onCleared?: (() => void) | undefined;
}) {
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const texts = useInjection(PlainTexts);
  const { tasks } = useSnapshot();
  const { banner: unpaired } = usePairingPrompt();
  const [deciding, setDeciding] = useState(false);
  const [refusal, setRefusal] = useState<OfficeFailure | undefined>(undefined);
  const standing = useRef<HTMLDivElement>(null);
  const ranIt = useId();
  const pairFirst = useId();
  const { plan, state } = proposal;
  // The plan the person first saw here: another one since is said, so it is read before it is approved.
  const [seen] = useState(plan?.digest);
  // A note that nothing here can install has no plan, and waits to be cleared.
  const pending = state === 'pending' && plan !== undefined;
  const replaced = proposal.replaced === true;
  const waiting = !replaced && (pending || ENDED.includes(state) || state === 'cannot-install');
  const offered = plan !== undefined && proposal.approveOffered === true;
  const copies = pending && !offered;
  const underWay = state === 'approved' || state === 'installing';
  const changed = (pending || offered) && seen !== undefined && plan?.digest !== seen;
  const abandoned =
    (waiting || underWay) &&
    proposal.taskIds.every((id) => {
      const task = tasks.find((each) => each.id === id);
      return task === undefined || task.status === 'closed';
    });

  const choose = async (choice: () => ReturnType<typeof run>, done: (() => void) | undefined) => {
    if (deciding) return;
    setDeciding(true);
    setRefusal(undefined);
    const [, refused] = await choice();
    setDeciding(false);
    if (!refused) {
      // The card first, since the button leaves with the old state; a list that loses the card takes focus after.
      standing.current?.focus();
      done?.();
    } else if (refused.view.name === 'ProposalRefusal') setRefusal(refused);
  };
  const decide = (decided: Decided) =>
    choose(
      () =>
        run(decided === 'skipped' ? 'toolProposals.skip' : 'toolProposals.decline', {
          proposalId: proposal.id,
        }),
      onDecided && (() => onDecided(decided)),
    );
  // A skip only removes a replaced proposal: the office keeps no decision of it.
  const clear = () =>
    choose(() => run('toolProposals.skip', { proposalId: proposal.id }), onCleared);
  const approve = (digest: string) => {
    const approvedAt = proposal.install?.approvedAt;
    return choose(
      () =>
        run('toolProposals.approve', {
          proposalId: proposal.id,
          digest,
          ...(approvedAt ? { approvedAt } : {}),
        }),
      onApproved,
    );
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
        {(state === 'pending' || state === 'cannot-install') && (
          <Badge variant="outline" className="font-normal">
            {t('toolProposals.wantsToInstall')}
          </Badge>
        )}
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
      {plan && <Plan plan={plan} offered={offered} copies={copies} underWay={underWay} />}
      <SaidBox label={t('toolProposals.agentSays')} rows={agentRows} />
      <SaidBox label={t('toolProposals.managerSays')} rows={managerRows} />
      {/* Always there, so what it comes to say is announced. */}
      <div
        ref={standing}
        role="status"
        tabIndex={-1}
        className={cn(
          'rounded-sm text-sm focus-visible:ring-2 focus-visible:ring-ring',
          state === 'pending' ? 'sr-only' : undefined,
        )}
      >
        {state === 'cannot-install' || state === 'skipped' || state === 'declined' ? (
          <Standing proposal={proposal} state={state} />
        ) : (
          <ToolInstallStanding proposal={proposal} />
        )}
      </div>
      <CannotInstallIds proposal={proposal} />
      <InstallerWords proposal={proposal} />
      {(replaced ||
        proposal.approveRefused === 'newer' ||
        (proposal.approveRefused === 'declined' && proposal.install?.why !== 'declined')) && (
        <p className="text-sm">
          {t(
            replaced || proposal.approveRefused === 'newer'
              ? 'toolProposals.refused.newer'
              : 'toolProposals.refused.declined',
          )}
        </p>
      )}
      {abandoned && <p className="text-sm">{t('toolProposals.noTaskWaits')}</p>}
      {changed && (
        <p role="alert" className="text-sm font-medium">
          {t('toolProposals.planChanged')}
        </p>
      )}
      {refusal && (
        <p role="alert" className="text-sm text-destructive">
          {failureMessage(refusal.view, t)}
        </p>
      )}
      {offered && unpaired && (
        <p id={pairFirst} className="text-sm">
          {t('toolProposals.pairFirst')}
        </p>
      )}
      {replaced && (
        <Button
          size="sm"
          variant="outline"
          className={cn('self-start', BUSY)}
          aria-disabled={deciding}
          {...singlePress(() => void clear())}
        >
          {t('toolProposals.clear')}
        </Button>
      )}
      {(waiting || offered) && (
        <div className="flex flex-wrap items-center gap-2">
          {offered && (
            <Button
              size="sm"
              className={BUSY}
              aria-disabled={deciding}
              aria-describedby={unpaired ? pairFirst : undefined}
              {...singlePress(() => void approve(plan.digest))}
            >
              <Download aria-hidden />
              {state === 'pending' ? t('toolProposals.approve') : t('toolProposals.approveAgain')}
            </Button>
          )}
          {copies && <CopyCommand command={plan.command} />}
          {waiting && (
            <>
              <Button
                size="sm"
                variant="outline"
                className={BUSY}
                aria-disabled={deciding}
                aria-describedby={copies ? ranIt : undefined}
                {...singlePress(() => void decide('skipped'))}
              >
                {t('toolProposals.skip')}
              </Button>
              <Button
                size="sm"
                variant="outline"
                className={BUSY}
                aria-disabled={deciding}
                {...singlePress(() => void decide('declined'))}
              >
                {t('toolProposals.decline')}
              </Button>
            </>
          )}
          {copies && (
            <p id={ranIt} className="text-xs text-muted-foreground">
              {t('toolProposals.ranCommand')}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

/** Where a proposal the person decided, or that nothing here can install, stands. */
function Standing({
  proposal,
  state,
}: {
  proposal: ToolProposalView;
  state: 'cannot-install' | 'skipped' | 'declined';
}) {
  const { t } = useTranslation();
  const texts = useInjection(PlainTexts);
  const { cannotInstall } = proposal;
  if (state === 'cannot-install' && cannotInstall) {
    return t('toolProposals.cannotInstall', { message: texts.clean(cannotInstall.message) });
  }
  return (
    <span className="text-muted-foreground">
      {t(`toolProposals.state.${state}`)}
      {state === 'declined' && proposal.install?.why === 'declined' && (
        <span className="block">{t('toolProposals.end.declined')}</span>
      )}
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
