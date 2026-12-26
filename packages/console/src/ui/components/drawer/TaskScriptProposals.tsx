import type { KeptScriptView, TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { useState } from 'react';
import { useSnapshot } from '../../app/OfficeHooks';
import { ScriptProposalCard } from './ScriptProposalCard';

/**
 * The scripts this task proposed, as cards in its conversation. A proposal kept here stays on screen with its answer even
 * when keeping it replaced an older script, which takes its id away.
 */
export function TaskScriptProposals({ task }: { task: TaskView }) {
  const snapshot = useSnapshot();
  const [decided, setDecided] = useState<Record<string, KeptScriptView>>({});
  const own = snapshot.scripts.filter(
    (script) => script.source.kind === 'task' && script.source.taskId === task.id,
  );
  const gone = Object.values(decided).filter(
    (script) => !own.some((other) => other.id === script.id),
  );

  return [...own, ...gone].map((script) => (
    <ScriptProposalCard
      key={script.id}
      script={script}
      decidedHere={script.id in decided}
      onKept={() => setDecided((before) => ({ ...before, [script.id]: script }))}
    />
  ));
}
