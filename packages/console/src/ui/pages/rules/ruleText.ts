import type { RuleView } from '@cubo/contract/contract/OfficeSnapshot';
import { useTranslation } from 'react-i18next';

const BUILT_IN_TEXT = {
  'builtin:force-push': { title: 'rules.builtInText.forcePush.title' },
  'builtin:force-push-short': { title: 'rules.builtInText.forcePushShort.title' },
  'builtin:wipe': { title: 'rules.builtInText.wipe.title' },
  'builtin:parallelize': {
    title: 'rules.builtInText.parallelize.title',
    text: 'rules.builtInText.parallelize.text',
  },
  'builtin:integrations': {
    title: 'rules.builtInText.integrations.title',
    text: 'rules.builtInText.integrations.text',
  },
  'builtin:pipe-to-shell': { title: 'rules.builtInText.pipeToShell.title' },
  'builtin:pipe-to-shell-wget': { title: 'rules.builtInText.pipeToShellWget.title' },
  'builtin:no-verify': { title: 'rules.builtInText.noVerify.title' },
  'builtin:chmod-777': { title: 'rules.builtInText.chmod777.title' },
  'builtin:npm-publish': { title: 'rules.builtInText.npmPublish.title' },
  'builtin:secret-env': { title: 'rules.builtInText.secretEnv.title' },
  'builtin:secret-pem': { title: 'rules.builtInText.secretPem.title' },
  'builtin:secret-ssh': { title: 'rules.builtInText.secretSsh.title' },
  'builtin:yarn-publish': { title: 'rules.builtInText.yarnPublish.title' },
  'builtin:secret-env-local': { title: 'rules.builtInText.secretEnvLocal.title' },
  'builtin:secret-env-named-local': { title: 'rules.builtInText.secretEnvNamedLocal.title' },
  'builtin:secret-env-production': { title: 'rules.builtInText.secretEnvProduction.title' },
  'builtin:secret-key': { title: 'rules.builtInText.secretKey.title' },
  'builtin:secret-p12': { title: 'rules.builtInText.secretP12.title' },
  'builtin:secret-pfx': { title: 'rules.builtInText.secretPfx.title' },
  'builtin:secret-ssh-ed25519': { title: 'rules.builtInText.secretSshEd25519.title' },
  'builtin:secret-ssh-ecdsa': { title: 'rules.builtInText.secretSshEcdsa.title' },
  'builtin:secret-ssh-dsa': { title: 'rules.builtInText.secretSshDsa.title' },
  'builtin:secret-ssh-here': { title: 'rules.builtInText.secretSsh.title' },
  'builtin:secret-ssh-ed25519-here': { title: 'rules.builtInText.secretSshEd25519.title' },
  'builtin:secret-ssh-ecdsa-here': { title: 'rules.builtInText.secretSshEcdsa.title' },
  'builtin:secret-ssh-dsa-here': { title: 'rules.builtInText.secretSshDsa.title' },
  'builtin:outside-content-is-data': {
    title: 'rules.builtInText.outsideContentIsData.title',
    text: 'rules.builtInText.outsideContentIsData.text',
  },
  'builtin:secrets-stay-secret': {
    title: 'rules.builtInText.secretsStaySecret.title',
    text: 'rules.builtInText.secretsStaySecret.text',
  },
  'builtin:verify-unusual-requests': {
    title: 'rules.builtInText.verifyUnusualRequests.title',
    text: 'rules.builtInText.verifyUnusualRequests.text',
  },
  'builtin:keep-security-on': {
    title: 'rules.builtInText.keepSecurityOn.title',
    text: 'rules.builtInText.keepSecurityOn.text',
  },
  'builtin:real-packages-only': {
    title: 'rules.builtInText.realPackagesOnly.title',
    text: 'rules.builtInText.realPackagesOnly.text',
  },
  'builtin:security-tradeoffs': {
    title: 'rules.builtInText.securityTradeoffs.title',
    text: 'rules.builtInText.securityTradeoffs.text',
  },
  'builtin:report-vulnerabilities-privately': {
    title: 'rules.builtInText.reportVulnerabilitiesPrivately.title',
    text: 'rules.builtInText.reportVulnerabilitiesPrivately.text',
  },
} as const;

/** The built-in limits that come as many rules, one pattern each, and read the same: by the start of their id. */
const BUILT_IN_GROUPS = [
  ['builtin:install-', 'rules.builtInText.installThroughProposal.title'],
  ['builtin:no-sudo', 'rules.builtInText.noSudo.title'],
] as const;

const isKnownBuiltIn = (id: string): id is keyof typeof BUILT_IN_TEXT =>
  Object.hasOwn(BUILT_IN_TEXT, id);

/** A rule's title and text as the user reads them: a built-in's in the user's language, the others as written. */
export function useRuleText(): (rule: RuleView) => {
  readonly title: string;
  readonly text: string;
} {
  const { t } = useTranslation();
  return (rule) => {
    const group = BUILT_IN_GROUPS.find(([start]) => rule.builtIn && rule.id.startsWith(start));
    if (group) return { title: t(group[1]), text: rule.text };
    if (!rule.builtIn || !isKnownBuiltIn(rule.id)) return { title: rule.title, text: rule.text };
    const keys = BUILT_IN_TEXT[rule.id];
    return { title: t(keys.title), text: 'text' in keys ? t(keys.text) : rule.text };
  };
}
