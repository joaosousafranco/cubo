import type { ToolStatus } from '@cubo/contract/kernel/ToolsForScripts';
import { Check, CircleAlert, CircleDashed } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Badge } from '../../components/primitives/badge';

/** One tool of the catalogue: its name, its version when known, and whether this computer has it. */
export function ToolRow({ tool }: { tool: ToolStatus }) {
  const { t } = useTranslation();
  return (
    <li
      aria-label={tool.name}
      className="flex flex-wrap items-center gap-2 rounded-lg border bg-card px-4 py-2.5"
    >
      <span className="font-mono text-sm font-medium">{tool.name}</span>
      {tool.version && (
        <span className="font-mono text-xs text-muted-foreground">{tool.version}</span>
      )}
      {tool.state === 'installed' && (
        <Badge variant="outline" className="ml-auto gap-1 font-normal">
          <Check aria-hidden className="size-3" />
          {t('tools.installed')}
        </Badge>
      )}
      {tool.state === 'missing' && (
        <Badge variant="outline" className="ml-auto gap-1 font-normal text-muted-foreground">
          <CircleDashed aria-hidden className="size-3" />
          {t('tools.missing')}
        </Badge>
      )}
      {tool.state === 'unreadable' && (
        <Badge variant="warning" className="ml-auto gap-1 font-normal">
          <CircleAlert aria-hidden className="size-3" />
          {t('tools.unreadable')}
        </Badge>
      )}
    </li>
  );
}
