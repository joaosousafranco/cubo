import type { SkillProposalView } from '@cubo/contract/contract/OfficeSnapshot';
import { useTranslation } from 'react-i18next';
import { ProposalActions } from './ProposalActions';
import { ProposalText } from './ProposalText';

/** A skill a task proposed: its description, its SKILL.md and the other files of its folder. */
export function ProposedSkillCard({ skill }: { skill: SkillProposalView }) {
  const { t } = useTranslation();
  const files = skill.files ?? [];

  return (
    <li aria-label={skill.id} className="flex flex-col gap-1.5 rounded-lg border bg-card px-4 py-3">
      <span className="font-mono text-sm font-medium">{skill.id}</span>
      <p className="text-sm">{skill.description}</p>
      {files.length > 0 && (
        <ul aria-label={t('proposals.files', { name: skill.id })} className="flex flex-col gap-0.5">
          {files.map((file) => (
            <li key={file.path} className="flex gap-2 font-mono text-xs text-muted-foreground">
              <span className="truncate">{file.path}</span>
              <span className="tabular-nums">{t('proposals.bytes', { size: file.size })}</span>
            </li>
          ))}
        </ul>
      )}
      <ProposalText text={skill.text} />
      <ProposalActions kind="skill" id={skill.id} name={skill.id} />
    </li>
  );
}
