import type { AgentTypeProposalView } from '@cubo/contract/contract/OfficeSnapshot';
import { useTranslation } from 'react-i18next';
import { Badge } from '../../components/primitives/badge';
import { ProposalActions } from './ProposalActions';
import { ProposalText } from './ProposalText';

/** An agent type a task proposed: what it says, and what its people may do, so you keep it knowing. */
export function ProposedAgentTypeCard({ agentType }: { agentType: AgentTypeProposalView }) {
  const { t } = useTranslation();
  const tools = agentType.tools ?? [];
  const skills = agentType.skills ?? [];

  return (
    <li
      aria-label={agentType.title}
      className="flex flex-col gap-1.5 rounded-lg border bg-card px-4 py-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium">{agentType.title}</span>
        <span className="font-mono text-xs text-muted-foreground">{agentType.id}</span>
      </div>
      <p className="text-sm">{agentType.description}</p>
      <ul
        aria-label={t('proposals.permissions', { name: agentType.title })}
        className="flex flex-wrap items-center gap-1.5"
      >
        <li>
          <Badge variant="outline" className="font-normal">
            {t('proposals.harness', { harness: agentType.harnessId })}
          </Badge>
        </li>
        <li>
          <Badge
            variant={agentType.mayWrite === false ? 'secondary' : 'warning'}
            className="font-normal"
          >
            {agentType.mayWrite === false ? t('proposals.cannotWrite') : t('proposals.mayWrite')}
          </Badge>
        </li>
        <li>
          <Badge
            variant={agentType.mayRun === false ? 'secondary' : 'warning'}
            className="font-normal"
          >
            {agentType.mayRun === false ? t('proposals.cannotRun') : t('proposals.mayRun')}
          </Badge>
        </li>
        {tools.map((tool) => (
          <li key={tool}>
            <Badge variant="outline" className="font-normal">
              {t(`agentTypes.tool.${tool}`)}
            </Badge>
          </li>
        ))}
      </ul>
      {skills.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {t('proposals.usesSkills', { skills: skills.join(', ') })}
        </p>
      )}
      <ProposalText text={agentType.instructions} />
      <ProposalActions kind="agentType" id={agentType.id} name={agentType.title} />
    </li>
  );
}
