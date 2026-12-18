import type { FloorView, FolderAgentTypeView } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import { FileText } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';

import { InlineCode } from '../../components/InlineCode';
import { Badge } from '../../components/primitives/badge';
import { Card, CardDescription, CardTitle } from '../../components/primitives/card';

const folderAgents = z.object({
  agentTypes: z.array(
    z.object({
      id: z.string(),
      description: z.string(),
      model: z.string().optional(),
      instructions: z.string(),
      path: z.string(),
    }),
  ),
});

/** The agents the floor's folder defines for its harnesses, read when the page opens on it; read-only. */
export function FolderAgentTypes({ floor }: { floor: FloorView }) {
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const [agents, setAgents] = useState<readonly FolderAgentTypeView[]>([]);
  const floorId = floor.id;
  useEffect(() => {
    let current = true;
    void run('agentTypes.folder', { floorId }).then(([value]) => {
      const read = folderAgents.safeParse(value);
      if (current && read.success) setAgents(read.data.agentTypes);
    });
    return () => {
      current = false;
    };
  }, [floorId, run]);
  if (agents.length === 0) return null;
  const title = t('agentTypes.inFolder', { floor: floor.name });
  return (
    <section aria-label={title} className="flex flex-col gap-3 px-4 pb-6 sm:px-6">
      <h2 className="font-medium">{title}</h2>
      <p className="-mt-2 text-xs text-muted-foreground">{t('agentTypes.inFolderHint')}</p>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {agents.map((agent) => (
          <Card key={agent.path} aria-label={agent.id}>
            <div className="flex items-start justify-between gap-2">
              <CardTitle className="font-mono text-sm wrap-anywhere">{agent.id}</CardTitle>
              {agent.model && (
                <Badge variant="outline">
                  {t('agentTypes.folderModel', { model: agent.model })}
                </Badge>
              )}
            </div>
            <CardDescription>
              <InlineCode text={agent.description} />
            </CardDescription>
            {agent.instructions && (
              <details className="text-sm">
                <summary className="cursor-pointer text-muted-foreground">
                  {t('agentTypes.folderInstructions')}
                </summary>
                <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap rounded-md border bg-muted/30 p-2 text-xs">
                  {agent.instructions}
                </pre>
              </details>
            )}
            <p className="mt-auto flex items-center gap-1.5 font-mono text-xs text-muted-foreground wrap-anywhere">
              <FileText className="size-3.5 shrink-0" aria-hidden />
              {agent.path}
            </p>
          </Card>
        ))}
      </div>
    </section>
  );
}
