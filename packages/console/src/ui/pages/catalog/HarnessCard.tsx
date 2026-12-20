import type { HarnessView } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import { KeyRound, Pencil, Radar, Settings2, Trash2, WandSparkles } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useDialogs } from '../../components/dialogs/DialogsContext';
import { HarnessLaunchLine } from '../../components/harness/HarnessLaunchLine';
import { IconButton } from '../../components/IconButton';
import { InlineCode } from '../../components/InlineCode';
import { Badge } from '../../components/primitives/badge';
import { Button } from '../../components/primitives/button';
import { Card, CardDescription, CardTitle } from '../../components/primitives/card';
import { HarnessEnvironment } from './HarnessEnvironment';

/**
 * A harness: how it starts and what its probe found; how its agent signs in, beside the variables it starts with; and
 * its own actions, probing, its settings and removing it, apart at the bottom.
 */
export function HarnessCard({ harness }: { harness: HarnessView }) {
  const { t } = useTranslation();
  const { run: command } = useInjection(OfficeStore);
  const { openDialog } = useDialogs();
  const [probing, setProbing] = useState(false);
  const [signingIn, setSigningIn] = useState<string>();
  const busy = probing || signingIn !== undefined;
  const probe = harness.probe;

  const runProbe = async () => {
    setProbing(true);
    const [, failure] = await command('harnesses.probe', { harnessId: harness.id });
    setProbing(false);
    if (!failure) toast.success(t('harnesses.probed', { agent: harness.name }));
  };

  /** Signs the harness in with one of its agent's methods: a sign-in window may open, so the reader is told first. */
  const signIn = async (methodId: string) => {
    setSigningIn(methodId);
    toast.info(t('harnesses.signInHint'));
    const [, failure] = await command('harnesses.authenticate', {
      harnessId: harness.id,
      methodId,
    });
    setSigningIn(undefined);
    if (!failure) toast.success(t('harnesses.signedIn'));
  };

  const methods = probe?.authMethods ?? [];
  const needsSignIn = probe?.needsSignIn === true;
  const signInSays = !probe
    ? t('harnesses.access.notProbed')
    : methods.length === 0
      ? t('harnesses.access.noMethods')
      : needsSignIn
        ? t('harnesses.access.needsSignIn')
        : t('harnesses.access.signInAgain');

  return (
    <Card aria-label={harness.name}>
      <div className="flex items-start justify-between gap-2">
        <CardTitle>{harness.name}</CardTitle>
        <div className="flex gap-1">
          {harness.builtIn && <Badge variant="secondary">{t('harnesses.builtIn')}</Badge>}
          {probe &&
            (needsSignIn ? (
              <Badge variant="warning">{t('harnesses.needsSignIn')}</Badge>
            ) : (
              <Badge variant="success">{t('harnesses.ready')}</Badge>
            ))}
        </div>
      </div>
      {harness.description && (
        <CardDescription>
          <InlineCode text={harness.description} />
        </CardDescription>
      )}
      <HarnessLaunchLine harness={harness} />
      {probe ? (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
          <dt className="text-muted-foreground">{t('harnesses.agent')}</dt>
          <dd>{[probe.agentName, probe.agentVersion].filter(Boolean).join(' ')}</dd>
          <dt className="text-muted-foreground">{t('harnesses.modes')}</dt>
          <dd>{probe.modes.map((mode) => mode.name).join(', ') || '—'}</dd>
          <dt className="text-muted-foreground">{t('harnesses.models')}</dt>
          <dd>{probe.models.map((model) => model.name).join(', ') || '—'}</dd>
          <dt className="text-muted-foreground">{t('harnesses.resume')}</dt>
          <dd>{probe.supportsResume ? '✓' : '—'}</dd>
        </dl>
      ) : (
        <p className="text-xs text-muted-foreground">{t('harnesses.notProbed')}</p>
      )}

      <section
        aria-label={t('harnesses.access.label')}
        className="flex flex-col gap-3 rounded-lg border bg-muted/40 p-3"
      >
        <div className="flex flex-col gap-1.5">
          <h4 className="flex items-center gap-1.5 text-xs font-medium">
            <KeyRound className="size-3.5 text-muted-foreground" aria-hidden />
            {t('harnesses.access.signIn')}
          </h4>
          <p className="text-xs text-muted-foreground">{signInSays}</p>
          {methods.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {methods.map((method) => (
                <Button
                  key={method.id}
                  size="sm"
                  variant={needsSignIn ? 'default' : 'outline'}
                  disabled={busy}
                  title={method.description}
                  onClick={() => signIn(method.id)}
                >
                  {signingIn === method.id
                    ? t('harnesses.signingIn')
                    : t('harnesses.signInWith', { method: method.name })}
                </Button>
              ))}
            </div>
          )}
        </div>
        <div className="border-t" />
        <HarnessEnvironment harness={harness} />
      </section>

      <div className="mt-auto flex items-center gap-1">
        <Button size="sm" variant="outline" disabled={busy} onClick={runProbe}>
          <Radar />
          {probing ? t('harnesses.probing') : t('harnesses.probe')}
        </Button>
        <span className="flex-1" />
        {!harness.builtIn && (
          <IconButton
            label={t('workshops.changeWith', { name: harness.name })}
            onClick={() =>
              openDialog({ kind: 'workshop', workshopKind: 'harness', targetId: harness.id })
            }
          >
            <WandSparkles aria-hidden />
          </IconButton>
        )}
        <IconButton
          label={harness.builtIn ? t('harnesses.settings') : t('harnesses.edit')}
          onClick={() => openDialog({ kind: 'harness', harnessId: harness.id })}
        >
          {harness.builtIn ? <Settings2 aria-hidden /> : <Pencil aria-hidden />}
        </IconButton>
        {!harness.builtIn && (
          <IconButton
            label={t('harnesses.remove')}
            onClick={() => command('harnesses.remove', { harnessId: harness.id })}
          >
            <Trash2 aria-hidden />
          </IconButton>
        )}
      </div>
    </Card>
  );
}
