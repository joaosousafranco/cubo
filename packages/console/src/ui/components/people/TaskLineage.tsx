import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import { ChevronRight, LayoutTemplate, Presentation, Workflow } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { Designs } from '../../../domain/models/Designs';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { TaskTree } from '../../../domain/models/TaskTree';
import { useOfficeView } from '../../app/OfficeHooks';
import { useDock } from '../dock/DockControl';
import { designIdsOn, withDesign } from '../dock/DockState';
import { TaskFlowView } from '../drawer/TaskFlowView';
import { cn } from '../primitives/utils';
import { Avatar } from './Avatar';

const taskPath = (task: TaskView) => `/floors/${task.floorId}/tasks/${task.id}`;

/**
 * What a sub-task is part of: the task the user gave and who leads it, any part in between, and this part, each by who
 * has it and its short title, each opening its own task page.
 */
export function TaskLineage({ task }: { task: TaskView }) {
  const taskTree = useInjection(TaskTree);
  const selectors = useInjection(OfficeSelectors);
  const { t } = useTranslation();
  // Each part with who has it, as plain data: the lineage draws again only when one of them changes.
  const chain = useOfficeView((snapshot) =>
    taskTree.lineageOf(snapshot, task).map((each) => ({
      task: each,
      person: selectors.personById(snapshot, each.staffId),
      worker: taskTree.workerName(snapshot, each),
    })),
  );
  if (chain.length === 1) return null;
  const role = (index: number) =>
    index === 0
      ? t('card.lineage.leads')
      : index === chain.length - 1
        ? t('card.lineage.thisPart')
        : t('card.lineage.part');
  return (
    <nav aria-label={t('card.lineage.title')} className="flex flex-col gap-1.5">
      <h3 className="text-xs font-medium text-muted-foreground">{t('card.lineage.title')}</h3>
      <ol className="flex flex-col gap-1">
        {chain.map(({ task: each, person, worker }, index) => {
          const current = each.id === task.id;
          return (
            <li
              key={each.id}
              className="flex min-w-0 items-center gap-1.5"
              style={{ paddingLeft: `${index * 0.75}rem` }}
            >
              {index > 0 && (
                <ChevronRight aria-hidden className="size-3 shrink-0 text-muted-foreground" />
              )}
              {person && (
                <span aria-hidden className="contents">
                  <Avatar look={person.look} name={person.name} size={18} />
                </span>
              )}
              <span className="shrink-0 text-xs font-medium">{worker}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{role(index)}</span>
              <Link
                to={taskPath(each)}
                aria-current={current || undefined}
                className={cn(
                  'min-w-0 truncate rounded-sm text-xs underline-offset-2 hover:underline',
                  current ? 'font-medium text-foreground' : 'text-brand',
                )}
                title={each.title}
              >
                {each.title}
              </Link>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/**
 * The flow of the whole work the task belongs to, from the task the user gave: every line and its stations, this
 * person's line standing out. A line opens its task page.
 */
export function PersonFlow({ task }: { task: TaskView }) {
  const taskTree = useInjection(TaskTree);
  const { t } = useTranslation();
  const navigate = useNavigate();
  const root = useOfficeView((snapshot) => taskTree.lineageOf(snapshot, task)[0]!);
  return (
    <details aria-label={t('flow.label')} className="group rounded-lg border">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-lg px-2.5 py-2 text-sm font-medium select-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none [&::-webkit-details-marker]:hidden">
        <ChevronRight
          aria-hidden
          className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90 motion-reduce:transition-none"
        />
        <Workflow aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        {t('flow.label')}
      </summary>
      <div className="border-t p-2">
        <TaskFlowView
          task={root}
          embedded
          highlight={task.id}
          onOpen={(line) => navigate(taskPath(line))}
        />
      </div>
    </details>
  );
}

/** The mock-ups and decks the task drew, each opening in its tab of the Designs pane. */
export function TaskDesigns({ task }: { task: TaskView }) {
  const designModel = useInjection(Designs);
  const { t } = useTranslation();
  const designs = useOfficeView((snapshot) => designModel.designsOfTask(snapshot, task.id));
  const all = useOfficeView((snapshot) =>
    snapshot.designs.map(({ id, floorId }) => ({ id, floorId })),
  );
  const { change } = useDock();
  if (designs.length === 0) return null;
  return (
    <section aria-label={t('card.designs')} className="flex flex-col gap-1.5">
      <h3 className="text-xs font-medium text-muted-foreground">{t('card.designs')}</h3>
      <ul className="flex flex-wrap gap-1.5">
        {designs.map((design) => {
          const Icon = design.kind === 'mockup' ? LayoutTemplate : Presentation;
          return (
            <li key={design.id}>
              <button
                type="button"
                onClick={() =>
                  change((now) =>
                    withDesign(now, design.id, design.kind, designIdsOn(all, design.floorId)),
                  )
                }
                className="flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 text-xs hover:bg-accent/60 [&_svg]:size-3.5"
              >
                <Icon aria-hidden />
                {design.title}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
