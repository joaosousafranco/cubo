import type { PermissionRequestView } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import { MessageCircleQuestion, ShieldQuestion } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';

import { Button } from '../primitives/button';
import { FolderAccessCard } from './FolderAccessCard';

/** The question a task's agent is waiting on, with its own answers as buttons. */
export function PermissionCard({
  taskId,
  request,
  personName,
}: {
  taskId: string;
  request: PermissionRequestView;
  personName: string;
}) {
  const { run } = useInjection(OfficeStore);
  return (
    <RequestCard
      request={request}
      personName={personName}
      onAnswer={(optionId) => void run('tasks.answer', { taskId, optionId })}
    />
  );
}

/** A permission or a question an agent waits on, whoever answers it. */
export function RequestCard({
  request,
  personName,
  onAnswer,
}: {
  request: PermissionRequestView;
  personName: string;
  onAnswer: (optionId: string) => void;
}) {
  const { t } = useTranslation();
  const note = useId();
  if (request.access) {
    return (
      <FolderAccessCard
        request={request}
        access={request.access}
        personName={personName}
        onAnswer={onAnswer}
      />
    );
  }
  const heading = t(request.question ? 'drawer.question' : 'drawer.permission', {
    name: personName,
  });
  const Icon = request.question ? MessageCircleQuestion : ShieldQuestion;
  // A question's choices weigh the same; a permission's allow stands out.
  const variant = (kind: string) =>
    kind.startsWith('allow')
      ? request.question
        ? 'outline'
        : 'default'
      : request.question
        ? 'ghost'
        : 'outline';
  return (
    <section
      aria-label={heading}
      className="flex flex-col gap-3 rounded-xl border-2 border-warning bg-warning/10 p-4"
    >
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <Icon className="size-4" />
        {heading}
      </h3>
      <p className="text-sm font-medium">{request.title}</p>
      {request.detail && (
        <pre className="max-h-48 overflow-auto rounded-md bg-background p-2 font-mono text-xs whitespace-pre-wrap">
          {request.detail}
        </pre>
      )}
      <div className="flex flex-wrap gap-2">
        {request.options.map((option) => (
          <Button
            key={option.id}
            size="sm"
            variant={variant(option.kind)}
            aria-describedby={option.recommended ? note : undefined}
            onClick={() => onAnswer(option.id)}
            className="h-auto min-h-8 max-w-full py-1.5 text-left whitespace-normal [overflow-wrap:anywhere]"
          >
            {/* One run of text, so a long label wraps inside the card with the star beside its first word. */}
            <span>
              {option.recommended && (
                <span aria-hidden="true" className="mr-1.5">
                  ★
                </span>
              )}
              {option.name}
            </span>
          </Button>
        ))}
      </div>
      {request.options.some((option) => option.recommended) && (
        <p id={note} className="text-xs text-muted-foreground">
          <span aria-hidden="true">★</span> {t('drawer.recommends', { name: personName })}
        </p>
      )}
    </section>
  );
}
