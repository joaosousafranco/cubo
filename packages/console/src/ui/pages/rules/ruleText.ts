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
  'builtin:report-vulnerabilities-privately': {
    title: 'rules.builtInText.reportVulnerabilitiesPrivately.title',
    text: 'rules.builtInText.reportVulnerabilitiesPrivately.text',
  },
} as const;

const isKnownBuiltIn = (id: string): id is keyof typeof BUILT_IN_TEXT =>
  Object.hasOwn(BUILT_IN_TEXT, id);

/** A rule's title and text as the user reads them: a built-in's in the user's language, the others as written. */
export function useRuleText(): (rule: RuleView) => {
  readonly title: string;
  readonly text: string;
} {
  const { t } = useTranslation();
  return (rule) => {
    if (!rule.builtIn || !isKnownBuiltIn(rule.id)) return { title: rule.title, text: rule.text };
    const keys = BUILT_IN_TEXT[rule.id];
    return { title: t(keys.title), text: 'text' in keys ? t(keys.text) : rule.text };
  };
}
