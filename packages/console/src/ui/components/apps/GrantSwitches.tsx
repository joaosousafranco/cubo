import type { AppPreview } from '@cubo/contract/contract/OfficeSnapshot';
import type { AppGrants } from '@cubo/contract/kernel/Apps';
import { WrittenOutTexts } from '@cubo/contract/kernel/WrittenOutTexts';
import { useInjection } from '@jsfsi-core/ts-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { useSnapshot } from '../../app/OfficeHooks';
import { Switch } from '../primitives/switch';

function Grant({
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}) {
  const id = useId();
  return (
    <li className="flex items-start gap-3">
      <Switch
        id={id}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onChange}
        className="mt-0.5"
      />
      <div className="flex min-w-0 flex-col">
        <label htmlFor={id} className="text-sm font-medium">
          {label}
        </label>
        <span className="text-xs text-muted-foreground wrap-anywhere">{hint}</span>
      </div>
    </li>
  );
}

/** Everything an app may do, in plain words, each with its switch: its commands, its page, its lead, people, automations. */
export function GrantSwitches({
  app,
  grants,
  disabled,
  onChange,
}: {
  app: AppPreview;
  grants: AppGrants;
  disabled?: boolean;
  onChange: (grants: AppGrants) => void;
}) {
  const selectors = useInjection(OfficeSelectors);
  const texts = useInjection(WrittenOutTexts);
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const lead = selectors.agentTypeById(snapshot, app.lead);
  const set = (change: Partial<AppGrants>) => onChange({ ...grants, ...change });
  const commands = app.commands.length > 0;
  const startsLead = app.commands.some((command) => command.lead);
  const leads = (app.leads ?? []).map((id) => selectors.agentTypeById(snapshot, id)?.title ?? id);
  return (
    <ul aria-label={t('apps.grantsTitle', { title: app.title })} className="flex flex-col gap-3">
      {app.commands.map((command) => (
        <Grant
          key={command.name}
          label={t('apps.grant.command', { title: texts.quotable(command.title) })}
          hint={[
            t(command.state ? 'apps.grant.commandStateHint' : 'apps.grant.commandHint', {
              run: texts.writtenOut(command.run),
            }),
            ...(command.lead ? [t('apps.grant.commandLeadHint')] : []),
          ].join(' ')}
          checked={grants.commands.includes(command.name)}
          disabled={disabled}
          onChange={(on) =>
            set({
              commands: on
                ? [...grants.commands, command.name]
                : grants.commands.filter((name) => name !== command.name),
            })
          }
        />
      ))}
      {app.page && (
        <Grant
          label={t('apps.grant.page')}
          hint={t('apps.grant.pageHint')}
          checked={grants.page}
          disabled={disabled}
          onChange={(page) => set({ page })}
        />
      )}
      {app.lead && (
        <Grant
          label={t('apps.grant.lead')}
          hint={[
            t(leads.length > 0 ? 'apps.grant.leadsHint' : 'apps.grant.leadHint', {
              type: lead?.title ?? app.lead,
              types: leads.join(', '),
            }),
            ...(startsLead ? [t('apps.grant.leadStartsHint')] : []),
          ].join(' ')}
          checked={grants.lead}
          disabled={disabled}
          onChange={(on) => set({ lead: on })}
        />
      )}
      {commands && (
        <Grant
          label={t('apps.grant.tools')}
          hint={t('apps.grant.toolsHint')}
          checked={grants.tools}
          disabled={disabled}
          onChange={(tools) => set({ tools })}
        />
      )}
      {commands && (
        <Grant
          label={t('apps.grant.automations')}
          hint={t('apps.grant.automationsHint')}
          checked={grants.automations}
          disabled={disabled}
          onChange={(automations) => set({ automations })}
        />
      )}
    </ul>
  );
}
