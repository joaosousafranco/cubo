import { KeyRound, Pencil, Radar, Trash2, Variable } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import type { HarnessView } from '#shared/contract/OfficeSnapshot';

import { useCommand } from '../../app/OfficeHooks';
import { HarnessLaunchLine } from '../../components/harness/HarnessLaunchLine';
import { IconButton } from '../../components/IconButton';
import { InlineCode } from '../../components/InlineCode';
import { Badge } from '../../components/primitives/badge';
import { Button } from '../../components/primitives/button';
import { Card, CardDescription, CardTitle } from '../../components/primitives/card';
import { useDialogs } from '../../dialogs/DialogsContext';

type Busy = { readonly kind: 'probe' } | { readonly kind: 'signIn'; readonly methodId: string };

export function HarnessCard({ harness }: { harness: HarnessView }) {
  const { t } = useTranslation();
  const command = useCommand();
  const { openDialog } = useDialogs();
  const [busy, setBusy] = useState<Busy | undefined>(undefined);
  const probe = harness.probe;
  const variables = Object.keys(harness.env);

  const runProbe = async () => {
    setBusy({ kind: 'probe' });
    const [, failure] = await command('harnesses.probe', { harnessId: harness.id });
    setBusy(undefined);
    if (!failure) toast.success(t('harnesses.probed', { agent: harness.name }));
  };

  const signIn = async (methodId: string) => {
    setBusy({ kind: 'signIn', methodId });
    toast.info(t('harnesses.signInHint'));
    const [, failure] = await command('harnesses.authenticate', { harnessId: harness.id, methodId });
    setBusy(undefined);
    if (!failure) toast.success(t('harnesses.signedIn'));
  };

  return (
    <Card aria-label={harness.name}>
      <div className="flex items-start justify-between gap-2">
        <CardTitle>{harness.name}</CardTitle>
        <div className="flex gap-1">
          {harness.builtIn && <Badge variant="secondary">{t('harnesses.builtIn')}</Badge>}
          {probe &&
            (probe.needsSignIn ? (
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
      {variables.length > 0 && (
        <p className="font-mono text-xs text-muted-foreground wrap-anywhere">
          {t('harnesses.variables', { names: variables.join(', ') })}
        </p>
      )}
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
      <div className="mt-auto flex flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled={busy !== undefined} onClick={runProbe}>
          <Radar />
          {busy?.kind === 'probe' ? t('harnesses.probing') : t('harnesses.probe')}
        </Button>
        {probe?.authMethods.map((method) => (
          <Button
            key={method.id}
            size="sm"
            variant={probe.needsSignIn ? 'default' : 'outline'}
            disabled={busy !== undefined}
            title={method.description}
            onClick={() => signIn(method.id)}
          >
            <KeyRound />
            {busy?.kind === 'signIn' && busy.methodId === method.id
              ? t('harnesses.signingIn')
              : t('harnesses.signInWith', { method: method.name })}
          </Button>
        ))}
        <IconButton
          label={harness.builtIn ? t('harnesses.env') : t('harnesses.edit')}
          onClick={() => openDialog({ kind: 'harness', harnessId: harness.id })}
        >
          {harness.builtIn ? <Variable aria-hidden /> : <Pencil aria-hidden />}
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
